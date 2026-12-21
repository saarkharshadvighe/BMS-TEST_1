import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';

class BuilderFormScreen extends StatefulWidget {
  final Map<String, dynamic>? existing;
  final List<dynamic> organisations;
  final List<dynamic> leadBuilders;
  final String? lockedOrganisationId;
  final String? lockedOrganisationName;
  final String? lockedParentBuilderId;
  final String? lockedParentBuilderName;
  final bool requireParentBuilder;

  /// Own-scope add (Organisation/Builder workspaces): read-only placement text,
  /// e.g. "Under Dupal Enterprises · Bajaj Industries network". When set, no
  /// parent/distributor choice is shown; the backend takes scope from the JWT.
  final String? scopeLine;
  /// "X of 5 sub-organisations used", shown at the top when a limit applies.
  final String? usageLine;
  /// Why creating is not allowed (limit reached); disables Create.
  final String? blockedReason;

  const BuilderFormScreen({
    super.key,
    this.existing,
    this.organisations = const [],
    this.leadBuilders = const [],
    this.lockedOrganisationId,
    this.lockedOrganisationName,
    this.lockedParentBuilderId,
    this.lockedParentBuilderName,
    this.requireParentBuilder = false,
    this.scopeLine,
    this.usageLine,
    this.blockedReason,
  });

  @override
  State<BuilderFormScreen> createState() => _BuilderFormScreenState();
}

class _BuilderFormScreenState extends State<BuilderFormScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _name;
  late final TextEditingController _code;
  late final TextEditingController _city;
  late final TextEditingController _state;
  late final TextEditingController _contact;

  String? _organisationId;
  String? _parentBuilderId;
  bool _submitting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final e = widget.existing;
    _name = TextEditingController(text: e?['name']?.toString() ?? '');
    _code = TextEditingController(text: e?['code']?.toString() ?? '');
    _city = TextEditingController(text: e?['city']?.toString() ?? '');
    _state = TextEditingController(text: e?['state']?.toString() ?? '');
    _contact = TextEditingController(text: e?['contact']?.toString() ?? '');
    _organisationId = widget.lockedOrganisationId ?? e?['organisationId']?.toString();
    _parentBuilderId = widget.lockedParentBuilderId ?? e?['parentBuilderId']?.toString();
  }

  @override
  void dispose() {
    for (final c in [_name, _code, _city, _state, _contact]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    if (widget.requireParentBuilder && _parentBuilderId == null) {
      setState(() => _error = 'This form requires a parent builder. Return to the parent workspace and try again.');
      return;
    }
    setState(() {
      _submitting = true;
      _error = null;
    });
    final api = context.read<AuthProvider>().api;
    final payload = <String, dynamic>{
      'name': _name.text.trim(),
      'code': _code.text.trim(),
      'city': _city.text.trim(),
      'state': _state.text.trim(),
      'contact': _contact.text.trim(),
      if (widget.existing == null && _organisationId != null)
        'organisationId': _organisationId,
      if (widget.existing == null && _parentBuilderId != null)
        'parentBuilderId': _parentBuilderId,
      if (widget.existing == null) 'isSubBuilder': widget.requireParentBuilder,
    };
    try {
      dynamic response;
      if (widget.existing == null) {
        response = await api.post('/builders', payload);
      } else {
        response = await api.patch('/builders/${widget.existing!['id']}', payload);
      }
      assert(() {
        debugPrint('[creation-debug] builder payload=${{
          'isSubBuilder': payload['isSubBuilder'],
          'parentBuilderId': payload['parentBuilderId'],
          'organisationId': payload['organisationId'],
        }} response=${{
          'id': response is Map ? response['id'] : null,
          'parentBuilderId': response is Map ? response['parentBuilderId'] : null,
          'organisationId': response is Map ? response['organisationId'] : null,
        }}');
        return true;
      }());
      // A create returns the new record so the caller can confirm it and
      // offer to invite its administrator; an edit returns true.
      if (mounted) {
        Navigator.of(context).pop(
          widget.existing == null && response is Map ? Map<String, dynamic>.from(response) : true,
        );
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e is ApiException ? e.message : 'Could not save: $e';
          _submitting = false;
        });
        ScaffoldMessenger.maybeOf(context)?.showSnackBar(
          SnackBar(content: Text(_error!)),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isEdit = widget.existing != null;
    final isSub = _parentBuilderId != null;
    final title = isEdit
        ? (isSub ? 'Edit Sub-builder' : 'Edit Builder')
        : (isSub ? 'Create Sub-builder' : 'Create Builder');

    return Scaffold(
      backgroundColor: BmsColors.pageBg,
      appBar: AppBar(
        backgroundColor: BmsColors.cardBg,
        foregroundColor: BmsColors.primaryText,
        elevation: 0,
        title: Text(title,
            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
        bottom: const PreferredSize(
          preferredSize: Size.fromHeight(1),
          child: Divider(height: 1, color: BmsColors.border),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(32, 28, 32, 40),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700, color: BmsColors.primaryText)),
            const SizedBox(height: 6),
            Text(isEdit ? 'Update builder information and network settings.' : 'Create a builder entity within the authorized network.', style: const TextStyle(color: BmsColors.secondaryText)),
            const SizedBox(height: 24),
            Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (widget.usageLine != null) ...[
                      Text(widget.usageLine!,
                          key: const ValueKey('form-usage-line'),
                          style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: Color(0xFF0F766E))),
                      const SizedBox(height: 8),
                    ],
                    if (widget.scopeLine != null) ...[
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        decoration: BoxDecoration(
                          color: BmsColors.pageBg,
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(color: BmsColors.border),
                        ),
                        child: Text(widget.scopeLine!,
                            key: const ValueKey('form-scope-line'),
                            style: const TextStyle(fontSize: 13, color: BmsColors.primaryText)),
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (widget.blockedReason != null) ...[
                      Text(widget.blockedReason!,
                          key: const ValueKey('form-blocked-reason'),
                          style: const TextStyle(fontSize: 12.5, color: BmsColors.errorText)),
                      const SizedBox(height: 12),
                    ],
                    if (!isEdit &&
                        widget.scopeLine == null &&
                        widget.lockedOrganisationId == null &&
                        widget.lockedParentBuilderId == null &&
                        widget.organisations.isNotEmpty) ...[
                      DropdownButtonFormField<String?>(
                        initialValue: _organisationId,
                        decoration: const InputDecoration(
                            labelText: 'Parent Organisation (optional)'),
                        items: [
                          const DropdownMenuItem<String?>(
                              value: null,
                              child: Text('Direct Distributor-managed Builder')),
                          ...widget.organisations.map((o) =>
                              DropdownMenuItem<String?>(
                                  value: o['id']?.toString(),
                                  child: Text(o['name']?.toString() ?? ''))),
                        ],
                        onChanged: (v) => setState(() => _organisationId = v),
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (widget.lockedOrganisationId != null && widget.scopeLine == null) ...[
                      InputDecorator(
                        decoration: const InputDecoration(
                          labelText: 'Inherited Organisation',
                          border: OutlineInputBorder(),
                        ),
                        child: Text(widget.lockedOrganisationName ??
                            widget.lockedOrganisationId!),
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (!isEdit &&
                        widget.scopeLine == null &&
                        widget.lockedParentBuilderId == null &&
                        widget.leadBuilders.isNotEmpty) ...[
                      DropdownButtonFormField<String?>(
                        initialValue: _parentBuilderId,
                        decoration: const InputDecoration(
                            labelText: 'Parent Builder (for Sub-builder)'),
                        items: [
                          const DropdownMenuItem<String?>(
                              value: null, child: Text('None (Lead Builder)')),
                          ...widget.leadBuilders.map((b) =>
                              DropdownMenuItem<String?>(
                                  value: b['id']?.toString(),
                                  child: Text(b['name']?.toString() ?? ''))),
                        ],
                        onChanged: (v) => setState(() => _parentBuilderId = v),
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (widget.lockedParentBuilderId != null && widget.scopeLine == null) ...[
                      InputDecorator(
                        decoration: const InputDecoration(
                          labelText: 'Parent Builder',
                          border: OutlineInputBorder(),
                        ),
                        child: Text(widget.lockedParentBuilderName ??
                            widget.lockedParentBuilderId!),
                      ),
                      const SizedBox(height: 12),
                    ],
                    TextFormField(
                      controller: _name,
                      decoration:
                          const InputDecoration(labelText: 'Builder Name *'),
                      validator: (v) =>
                          (v == null || v.trim().isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _code,
                      decoration: const InputDecoration(labelText: 'Code'),
                    ),
                    const SizedBox(height: 12),
                    LayoutBuilder(builder: (context, constraints) {
                      final fields = [
                        TextFormField(controller: _city, decoration: const InputDecoration(labelText: 'City')),
                        TextFormField(controller: _state, decoration: const InputDecoration(labelText: 'State')),
                      ];
                      return constraints.maxWidth >= 700
                          ? Row(children: [Expanded(child: fields[0]), const SizedBox(width: 12), Expanded(child: fields[1])])
                          : Column(children: [fields[0], const SizedBox(height: 12), fields[1]]);
                    }),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _contact,
                      decoration: const InputDecoration(labelText: 'Contact'),
                    ),
                    const SizedBox(height: 18),
                    // Errors sit next to the Save button so they are always
                    // seen after pressing it.
                    if (_error != null) ...[
                      Container(
                        key: const ValueKey('form-error'),
                        margin: const EdgeInsets.only(bottom: 12),
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: BmsColors.errorBg,
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Icon(Icons.error_outline, size: 16, color: BmsColors.errorText),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(_error!,
                                  style: const TextStyle(
                                      color: BmsColors.errorText, fontSize: 12.5)),
                            ),
                          ],
                        ),
                      ),
                    ],
                    Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        OutlinedButton(
                          onPressed: _submitting
                              ? null
                              : () => Navigator.of(context).pop(false),
                          child: const Text('Cancel'),
                        ),
                        const SizedBox(width: 10),
                        FilledButton(
                          key: const ValueKey('form-submit'),
                          onPressed: _submitting || widget.blockedReason != null ? null : _submit,
                          style: FilledButton.styleFrom(
                              backgroundColor: BmsColors.activeTeal),
                          child: _submitting
                              ? const SizedBox(
                                  width: 16,
                                  height: 16,
                                  child: CircularProgressIndicator(
                                      strokeWidth: 2, color: Colors.white))
                              : Text(
                                  isEdit
                                      ? 'Save Changes'
                                      : (isSub
                                          ? 'Create Sub-builder'
                                          : 'Create Builder')),
                        ),
                      ],
                    ),
                  ],
                ),
            ),
          ],
        ),
      ),
    );
  }
}
