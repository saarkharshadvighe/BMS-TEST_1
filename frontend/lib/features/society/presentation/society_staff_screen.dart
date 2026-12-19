import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/responsive_form_page.dart';

class SocietyStaffScreen extends StatefulWidget {
  final String? societyId;
  final String? towerId;

  const SocietyStaffScreen({super.key, this.societyId, this.towerId});

  @override
  State<SocietyStaffScreen> createState() => _SocietyStaffScreenState();
}

class _SocietyStaffScreenState extends State<SocietyStaffScreen> {
  List<Map<String, dynamic>> _staff = [];
  List<Map<String, dynamic>> _towers = [];
  bool _loading = true;
  String? _error;

  static const _staffRoles = [
    'plumber',
    'watchman',
    'electrician',
    'cleaner',
    'supervisor',
    'other',
  ];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final api = context.read<AuthProvider>().api;
      final q = widget.societyId != null ? '?societyId=${widget.societyId}' : '';
      final staffParams = <String>[];
      if (widget.societyId != null) staffParams.add('societyId=${widget.societyId}');
      if (widget.towerId != null) staffParams.add('towerId=${widget.towerId}');
      final staffQs = staffParams.isNotEmpty ? '?${staffParams.join('&')}' : '';
      final staffRes = List<dynamic>.from(await api.get('/society-ops/staff$staffQs'));
      final towersRes = List<dynamic>.from(await api.get('/towers$q'));
      if (!mounted) return;
      setState(() {
        _staff = staffRes.map((e) => Map<String, dynamic>.from(e)).toList();
        _towers = towersRes.map((e) => Map<String, dynamic>.from(e)).toList();
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _openRegisterDialog() async {
    final formKey = GlobalKey<FormState>();
    final fullName = TextEditingController();
    final contact = TextEditingController();
    final email = TextEditingController();
    final username = TextEditingController();
    final password = TextEditingController();
    String staffRole = 'plumber';
    String scope = 'society';
    final selectedTowerIds = <String>{};

    void genCreds() {
      final clean = fullName.text
          .trim()
          .toLowerCase()
          .replaceAll(RegExp(r'[^a-z0-9]'), '');
      final prefix = clean.isEmpty ? 'staff' : clean.substring(0, math.min(6, clean.length));
      final num = 100 + math.Random().nextInt(899);
      username.text = '${prefix}_${staffRole}_$num';
      if (email.text.trim().isEmpty) {
        email.text = '${username.text}@saarkbms.local';
      }
      password.text = 'Staff@${num}9';
    }

    await showResponsiveForm(
      context: context,
      title: 'Register Staff & Login',
      submitLabel: 'Register Staff',
      maxWidth: 500,
      builder: (ctx, setDlgState, _) => Form(
        key: formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextFormField(
              controller: fullName,
              decoration: const InputDecoration(labelText: 'Staff Full Name *'),
              validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
            ),
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              initialValue: staffRole,
              decoration: const InputDecoration(labelText: 'Staff Role *'),
              items: _staffRoles
                  .map((r) => DropdownMenuItem(
                        value: r,
                        child: Text(r[0].toUpperCase() + r.substring(1)),
                      ))
                  .toList(),
              onChanged: (v) => setDlgState(() => staffRole = v ?? 'plumber'),
            ),
            const SizedBox(height: 10),
            TextFormField(
              controller: contact,
              decoration: const InputDecoration(
                  labelText: 'Contact Number * (shown in Resident Contacts)'),
              validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
            ),
            const SizedBox(height: 12),
            const Text('Assign To:',
                style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
            const SizedBox(height: 6),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'society', label: Text('Whole Society')),
                ButtonSegment(value: 'towers', label: Text('1 or Many Towers')),
              ],
              selected: {scope},
              onSelectionChanged: (s) => setDlgState(() => scope = s.first),
            ),
            if (scope == 'towers') ...[
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: _towers.map((t) {
                  final id = t['id'].toString();
                  final selected = selectedTowerIds.contains(id);
                  return FilterChip(
                    label: Text(t['name'] ?? 'Tower'),
                    selected: selected,
                    onSelected: (val) => setDlgState(() {
                      if (val) {
                        selectedTowerIds.add(id);
                      } else {
                        selectedTowerIds.remove(id);
                      }
                    }),
                  );
                }).toList(),
              ),
            ],
            const Divider(height: 22),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text('Staff Login Credentials',
                    style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                TextButton.icon(
                  onPressed: () => setDlgState(genCreds),
                  icon: const Icon(Icons.auto_awesome, size: 15),
                  label: const Text('Auto-Generate'),
                ),
              ],
            ),
            TextFormField(
              controller: username,
              decoration: const InputDecoration(
                  labelText: 'Username (leave blank to auto-generate)'),
            ),
            const SizedBox(height: 8),
            TextFormField(
              controller: password,
              decoration: const InputDecoration(
                  labelText: 'Password (leave blank to auto-generate)'),
            ),
            const SizedBox(height: 8),
            TextFormField(
              controller: email,
              decoration: const InputDecoration(labelText: 'Email (optional)'),
            ),
          ],
        ),
      ),
      onSubmit: (ctx) async {
        if (!formKey.currentState!.validate()) return;
        try {
          final res = await context.read<AuthProvider>().api.post(
            '/society-ops/staff',
            {
              if (widget.societyId != null) 'societyId': widget.societyId,
              'fullName': fullName.text.trim(),
              'staffRole': staffRole,
              'contactNumber': contact.text.trim(),
              'email': email.text.trim(),
              'username': username.text.trim(),
              'password': password.text.trim(),
              'assignmentScope': scope,
              'towerIds': selectedTowerIds.toList(),
            },
          );
          if (ctx.mounted) Navigator.pop(ctx);
          final creds = res['credentials'] as Map<String, dynamic>?;
          if (mounted && creds != null) {
            await showDialog(
              context: context,
              builder: (dCtx) => AlertDialog(
                title: const Text('Staff Registered & Login Created'),
                content: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                        'Staff now appears in Resident Contacts and can log in with:'),
                    const SizedBox(height: 10),
                    SelectableText('Username: ${creds['username']}',
                        style: const TextStyle(fontWeight: FontWeight.bold)),
                    SelectableText('Password: ${creds['password']}',
                        style: const TextStyle(fontWeight: FontWeight.bold)),
                  ],
                ),
                actions: [
                  TextButton.icon(
                    onPressed: () {
                      Clipboard.setData(ClipboardData(
                          text:
                              'Username: ${creds['username']}\nPassword: ${creds['password']}'));
                      ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('Copied!')));
                    },
                    icon: const Icon(Icons.copy, size: 16),
                    label: const Text('Copy'),
                  ),
                  FilledButton(
                    onPressed: () => Navigator.pop(dCtx),
                    child: const Text('Done'),
                  ),
                ],
              ),
            );
          }
          _load();
        } catch (e) {
          if (ctx.mounted) {
            ScaffoldMessenger.of(ctx)
                .showSnackBar(SnackBar(content: Text(e.toString())));
          }
        }
      },
    );
  }

  Future<void> _toggleActive(Map<String, dynamic> staff) async {
    try {
      await context.read<AuthProvider>().api.patch(
        '/society-ops/staff/${staff['id']}',
        {'isActive': !(staff['isActive'] == true)},
      );
      _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final canManage = auth.isSuperAdmin || auth.isSocietyManager;

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 8),
          child: Wrap(
            spacing: 12,
            runSpacing: 8,
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    canManage
                        ? 'Staff, Roles & Resident Contacts'
                        : 'Society Staff Contacts',
                    style: Theme.of(context)
                        .textTheme
                        .headlineSmall
                        ?.copyWith(fontWeight: FontWeight.bold),
                  ),
                  Text(
                    'Plumbers, watchmen, electricians & staff assigned tower-wise or society-wide',
                    style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                  ),
                ],
              ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(onPressed: _load, icon: const Icon(Icons.refresh)),
                  if (canManage)
                    FilledButton.icon(
                      onPressed: _openRegisterDialog,
                      icon: const Icon(Icons.person_add),
                      label: const Text('Register Staff'),
                    ),
                ],
              ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? Center(child: Text('Error: $_error'))
                  : _staff.isEmpty
                      ? const Center(
                          child: Text('No staff registered in this society yet.'))
                      : ListView.builder(
                          padding: const EdgeInsets.all(20),
                          itemCount: _staff.length,
                          itemBuilder: (ctx, i) {
                            final s = _staff[i];
                            final active = s['isActive'] == true;
                            final role = (s['staffRole'] ?? 'other').toString();
                            final towerNames = (s['towerNames'] as List? ?? [])
                                .map((e) => e.toString())
                                .join(', ');
                            return Card(
                              margin: const EdgeInsets.only(bottom: 10),
                              child: ListTile(
                                leading: CircleAvatar(
                                  backgroundColor:
                                      const Color(0xFF0D9488).withValues(alpha: 0.14),
                                  child: const Icon(Icons.engineering,
                                      color: Color(0xFF0D9488)),
                                ),
                                title: Row(
                                  children: [
                                    Text(s['fullName'] ?? '',
                                        style: const TextStyle(
                                            fontWeight: FontWeight.bold)),
                                    const SizedBox(width: 8),
                                    Chip(
                                      label: Text(role.toUpperCase(),
                                          style: const TextStyle(fontSize: 10)),
                                      visualDensity: VisualDensity.compact,
                                    ),
                                  ],
                                ),
                                subtitle: Text(
                                  'Phone: ${s['contactNumber'] ?? '-'} • Scope: $towerNames'
                                  '${s['username'] != null ? '\nLogin: ${s['username']}' : ''}',
                                ),
                                isThreeLine: s['username'] != null,
                                trailing: canManage
                                    ? Switch(
                                        value: active,
                                        onChanged: (_) => _toggleActive(s),
                                      )
                                    : Icon(
                                        active
                                            ? Icons.check_circle
                                            : Icons.cancel,
                                        color: active ? Colors.green : Colors.grey,
                                      ),
                              ),
                            );
                          },
                        ),
        ),
      ],
    );
  }
}
