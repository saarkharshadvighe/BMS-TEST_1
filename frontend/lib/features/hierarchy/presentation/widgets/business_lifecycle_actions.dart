import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

/// 'organisation' or 'builder' (the backend routes /organisations and /builders).
enum BusinessKind { organisation, builder }

String _route(BusinessKind kind) => kind == BusinessKind.organisation ? '/organisations' : '/builders';

String businessKindLabel(BusinessKind kind, Map<String, dynamic> item) => kind == BusinessKind.organisation
    ? (item['parentOrganisationId'] != null ? 'Sub-organisation' : 'Organisation')
    : (item['parentBuilderId'] != null ? 'Sub-builder' : 'Builder');

/// Mirrors the backend rule (the backend stays authoritative):
/// Super Admin any; Distributor anything listed in its network; Organisation
/// admin its sub-organisations and builders/sub-builders; Builder admin its
/// sub-builders. Never one's own business.
bool canManageBusiness(AuthProvider auth, BusinessKind kind, Map<String, dynamic> item) {
  final ws = auth.workspace;
  final role = ws?['role']?.toString();
  final id = item['id']?.toString();
  if (id == null) return false;
  if (auth.isSuperAdmin || role == 'distributor_admin') return true;
  if (role == 'organisation_admin') {
    final own = ws?['organisationId']?.toString();
    if (kind == BusinessKind.organisation) return id != own && item['parentOrganisationId']?.toString() == own;
    return true; // builders are listed only inside the organisation's branch
  }
  if (role == 'builder_admin') {
    return kind == BusinessKind.builder && id != ws?['builderId']?.toString() && item['parentBuilderId']?.toString() == ws?['builderId']?.toString();
  }
  return false;
}

String _message(Object e) => e is ApiException ? e.message : e.toString();

/// Disable or enable. Returns true when the status changed.
Future<bool> toggleBusinessEnabled(BuildContext context, {required BusinessKind kind, required Map<String, dynamic> item}) async {
  final enabled = item['isEnabled'] != false;
  final name = item['name']?.toString() ?? 'this business';
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(enabled ? 'Disable $name?' : 'Enable $name?'),
      content: SizedBox(
        width: 440,
        child: Text(enabled
            ? 'Its administrator will not be able to sign in until you enable it again. Its societies, residents and records stay as they are.'
            : 'Its administrator will be able to sign in again.'),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(
          key: const ValueKey('business-status-confirm'),
          onPressed: () => Navigator.pop(ctx, true),
          child: Text(enabled ? 'Disable' : 'Enable'),
        ),
      ],
    ),
  );
  if (ok != true || !context.mounted) return false;
  try {
    await context.read<AuthProvider>().api.patch('${_route(kind)}/${item['id']}/status', {'isEnabled': !enabled});
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(enabled ? '$name disabled' : '$name enabled')));
    }
    return true;
  } catch (e) {
    if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Could not change the status: ${_message(e)}')));
    return false;
  }
}

/// Remove (soft delete). Lists what is still under the business first; the
/// confirmation needs the exact business name. Returns true when removed.
Future<bool> removeBusiness(BuildContext context, {required BusinessKind kind, required Map<String, dynamic> item}) async {
  final api = context.read<AuthProvider>().api;
  final name = item['name']?.toString() ?? '';
  Map<String, dynamic> check;
  try {
    check = Map<String, dynamic>.from(await api.get('${_route(kind)}/${item['id']}/removal-check') as Map);
  } catch (e) {
    if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Could not check this business: ${_message(e)}')));
    return false;
  }
  if (!context.mounted) return false;
  if (check['canRemove'] != true) {
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('$name cannot be removed yet'),
        content: SizedBox(
          width: 440,
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Still under it:'),
            const SizedBox(height: 6),
            Text(check['summary']?.toString() ?? '', key: const ValueKey('business-remove-blockers'), style: const TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 12),
            const Text('Remove or move those first. You can disable the business instead to stop its administrator signing in.'),
          ]),
        ),
        actions: [FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('OK'))],
      ),
    );
    return false;
  }
  final ok = await showDialog<bool>(
    context: context,
    builder: (_) => _RemoveConfirmDialog(name: name, type: check['type']?.toString() ?? businessKindLabel(kind, item)),
  );
  if (ok != true || !context.mounted) return false;
  try {
    await api.delete('${_route(kind)}/${item['id']}', {'confirmName': name});
    if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$name removed')));
    return true;
  } catch (e) {
    if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Could not remove: ${_message(e)}')));
    return false;
  }
}

class _RemoveConfirmDialog extends StatefulWidget {
  const _RemoveConfirmDialog({required this.name, required this.type});

  final String name;
  final String type;

  @override
  State<_RemoveConfirmDialog> createState() => _RemoveConfirmDialogState();
}

class _RemoveConfirmDialogState extends State<_RemoveConfirmDialog> {
  final _typed = TextEditingController();

  @override
  void dispose() {
    _typed.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final matches = _typed.text.trim() == widget.name.trim();
    return AlertDialog(
      title: Text('Remove ${widget.type}'),
      content: SizedBox(
        width: 440,
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${widget.name} will be removed from your network. Its administrator access ends and pending invitations are cancelled. '
              'The record and its history are kept.'),
          const SizedBox(height: 14),
          Text('Type ${widget.name} to confirm', style: const TextStyle(fontWeight: FontWeight.w600)),
          const SizedBox(height: 6),
          TextField(
            key: const ValueKey('business-remove-name'),
            controller: _typed,
            autofocus: true,
            decoration: const InputDecoration(border: OutlineInputBorder(), isDense: true),
            onChanged: (_) => setState(() {}),
          ),
        ]),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
        FilledButton(
          key: const ValueKey('business-remove-confirm'),
          style: FilledButton.styleFrom(backgroundColor: const Color(0xFFBA1A1A)),
          onPressed: matches ? () => Navigator.pop(context, true) : null,
          child: const Text('Remove'),
        ),
      ],
    );
  }
}

/// The ⋮ menu (Disable/Enable, Remove) used on cards and detail views.
class BusinessMoreMenu extends StatelessWidget {
  const BusinessMoreMenu({super.key, required this.isEnabled, required this.onToggleEnabled, required this.onRemove});

  final bool isEnabled;
  final VoidCallback onToggleEnabled;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) => PopupMenuButton<String>(
        key: const ValueKey('business-more'),
        tooltip: 'More actions',
        icon: const Icon(Icons.more_vert, size: 18),
        onSelected: (v) => v == 'status' ? onToggleEnabled() : onRemove(),
        itemBuilder: (_) => [
          PopupMenuItem(
            value: 'status',
            child: ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              leading: Icon(isEnabled ? Icons.block : Icons.check_circle_outline, size: 18),
              title: Text(isEnabled ? 'Disable' : 'Enable'),
            ),
          ),
          const PopupMenuItem(
            value: 'remove',
            child: ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              leading: Icon(Icons.delete_outline, size: 18, color: Color(0xFFBA1A1A)),
              title: Text('Remove', style: TextStyle(color: Color(0xFFBA1A1A))),
            ),
          ),
        ],
      );
}
