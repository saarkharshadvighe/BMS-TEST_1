import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';

class OrganisationFormScreen extends StatefulWidget {
  final Map<String, dynamic>? existing;
  final List<dynamic> distributors;
  final List<dynamic> leadOrganisations;
  final String? lockedParentOrganisationId;
  final String? lockedParentOrganisationName;
  final String? defaultDistributorId;
  final bool requireParentOrganisation;

  /// Own-scope add (Organisation/Builder workspaces): read-only placement text,
  /// e.g. "Under Dupal Enterprises · Bajaj Industries network". When set, no
  /// parent/distributor choice is shown; the backend takes scope from the JWT.
  final String? scopeLine;
  /// "X of 5 sub-organisations used", shown at the top when a limit applies.
  final String? usageLine;
  /// Why creating is not allowed (limit reached); disables Create.
  final String? blockedReason;

  const OrganisationFormScreen({
    super.key,
    this.existing,
    this.distributors = const [],
    this.leadOrganisations = const [],
    this.lockedParentOrganisationId,
    this.lockedParentOrganisationName,
    this.defaultDistributorId,
    this.requireParentOrganisation = false,
    this.scopeLine,
    this.usageLine,
    this.blockedReason,
  });

  @override
  State<OrganisationFormScreen> createState() => _OrganisationFormScreenState();
}

class _OrganisationFormScreenState extends State<OrganisationFormScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _name;
  late final TextEditingController _address;
  late final TextEditingController _pincode;
  late final TextEditingController _contact;
  late final TextEditingController _deviceLimit;
  late final TextEditingController _logoUrl;
  late final TextEditingController _themeUrl;

  String? _distId;
  String? _parentOrgId;
  bool _isEnabled = true;
  bool _isPaid = false;
  bool _submitting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final e = widget.existing;
    _name = TextEditingController(text: e?['name']?.toString() ?? '');
    _address = TextEditingController(text: e?['address']?.toString() ?? '');
    _pincode = TextEditingController(text: e?['pincode']?.toString() ?? '');
    _contact = TextEditingController(text: e?['contact']?.toString() ?? '');
    _deviceLimit = TextEditingController(
        text: (e?['deviceLimit'] ?? 100).toString());
    _logoUrl = TextEditingController(text: e?['logoUrl']?.toString() ?? '');
    _themeUrl = TextEditingController(text: e?['themeUrl']?.toString() ?? '');
    _distId = e?['distributorId']?.toString() ?? widget.defaultDistributorId;
    _parentOrgId = widget.lockedParentOrganisationId ??
        e?['parentOrganisationId']?.toString();
    _isEnabled = e?['isEnabled'] ?? true;
    _isPaid = e?['isPaid'] ?? false;
  }

  @override
  void dispose() {
    for (final c in [
      _name,
      _address,
      _pincode,
      _contact,
      _deviceLimit,
      _logoUrl,
      _themeUrl
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    if (widget.requireParentOrganisation && _parentOrgId == null) {
      setState(() => _error = 'This form requires a parent organisation. Return to the parent workspace and try again.');
      return;
    }
    setState(() {
      _submitting = true;
      _error = null;
    });
    final api = context.read<AuthProvider>().api;
    final body = <String, dynamic>{
      if (_distId != null) 'distributorId': _distId,
      if (widget.existing == null && _parentOrgId != null)
        'parentOrganisationId': _parentOrgId,
      if (widget.existing == null) 'isSubOrganisation': widget.requireParentOrganisation,
      'name': _name.text.trim(),
      'address': _address.text.trim(),
      'pincode': _pincode.text.trim(),
      'contact': _contact.text.trim(),
      'deviceLimit': int.tryParse(_deviceLimit.text.trim()) ?? 100,
      'logoUrl': _logoUrl.text.trim(),
      'themeUrl': _themeUrl.text.trim(),
      'isEnabled': _isEnabled,
      'isPaid': _isPaid,
    };
    try {
      dynamic response;
      if (widget.existing == null) {
        response = await api.post('/organisations', body);
      } else {
        response = await api.patch('/organisations/${widget.existing!['id']}', body);
      }
      assert(() {
        debugPrint('[creation-debug] organisation payload=${{
          'isSubOrganisation': body['isSubOrganisation'],
          'parentOrganisationId': body['parentOrganisationId'],
        }} response=${{
          'id': response is Map ? response['id'] : null,
          'parentOrganisationId': response is Map ? response['parentOrganisationId'] : null,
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
    final auth = context.watch<AuthProvider>();
    final isEdit = widget.existing != null;
    final isSub = _parentOrgId != null;
    final title = isEdit
        ? (isSub ? 'Edit Sub-organisation' : 'Edit Organisation')
        : (isSub ? 'Create Sub-organisation' : 'Create Organisation');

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
            Text(isEdit ? 'Update business information and network settings.' : 'Create a business entity within the authorized network.', style: const TextStyle(color: BmsColors.secondaryText)),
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
                        widget.lockedParentOrganisationId == null &&
                        auth.isSuperAdmin &&
                        widget.distributors.isNotEmpty) ...[
                      DropdownButtonFormField<String?>(
                        initialValue: _distId,
                        decoration: const InputDecoration(
                            labelText: 'Parent Distributor (optional)'),
                        items: [
                          const DropdownMenuItem<String?>(
                              value: null,
                              child: Text('Independent (No Distributor)')),
                          ...widget.distributors.map((d) =>
                              DropdownMenuItem<String?>(
                                  value: d['id']?.toString(),
                                  child: Text(d['name']?.toString() ?? ''))),
                        ],
                        onChanged: (v) => setState(() => _distId = v),
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (widget.lockedParentOrganisationId != null && widget.scopeLine == null) ...[
                      InputDecorator(
                        decoration: const InputDecoration(
                          labelText: 'Parent Organisation',
                          border: OutlineInputBorder(),
                        ),
                        child: Text(widget.lockedParentOrganisationName ??
                            widget.lockedParentOrganisationId!),
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (!isEdit &&
                        widget.lockedParentOrganisationId == null &&
                        widget.leadOrganisations.isNotEmpty) ...[
                      DropdownButtonFormField<String?>(
                        initialValue: _parentOrgId,
                        decoration: const InputDecoration(
                            labelText: 'Parent Organisation (for Sub-org)'),
                        items: [
                          const DropdownMenuItem<String?>(
                              value: null,
                              child: Text('None (Lead Organisation)')),
                          ...widget.leadOrganisations.map((o) =>
                              DropdownMenuItem<String?>(
                                  value: o['id']?.toString(),
                                  child: Text(o['name']?.toString() ?? ''))),
                        ],
                        onChanged: (v) => setState(() => _parentOrgId = v),
                      ),
                      const SizedBox(height: 12),
                    ],
                    TextFormField(
                      controller: _name,
                      decoration: const InputDecoration(
                          labelText: 'Organisation Name *'),
                      validator: (v) =>
                          (v == null || v.trim().isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _address,
                      decoration: const InputDecoration(labelText: 'Address'),
                    ),
                    const SizedBox(height: 12),
                    LayoutBuilder(builder: (context, constraints) {
                      final fields = [
                        TextFormField(controller: _pincode, decoration: const InputDecoration(labelText: 'Pincode')),
                        TextFormField(controller: _contact, decoration: const InputDecoration(labelText: 'Contact')),
                      ];
                      return constraints.maxWidth >= 700
                          ? Row(children: [Expanded(child: fields[0]), const SizedBox(width: 12), Expanded(child: fields[1])])
                          : Column(children: [fields[0], const SizedBox(height: 12), fields[1]]);
                    }),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _deviceLimit,
                      keyboardType: TextInputType.number,
                      decoration:
                          const InputDecoration(labelText: 'Device Limit'),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: Material(
                            color: Colors.transparent,
                            child: SwitchListTile(
                              contentPadding: EdgeInsets.zero,
                              title: const Text('Enabled',
                                  style: TextStyle(fontSize: 13)),
                              value: _isEnabled,
                              onChanged: (v) => setState(() => _isEnabled = v),
                            ),
                          ),
                        ),
                        Expanded(
                          child: Material(
                            color: Colors.transparent,
                            child: SwitchListTile(
                              contentPadding: EdgeInsets.zero,
                              title: const Text('Paid',
                                  style: TextStyle(fontSize: 13)),
                              value: _isPaid,
                              onChanged: (v) => setState(() => _isPaid = v),
                            ),
                          ),
                        ),
                      ],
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
                              : Text(isEdit
                                  ? 'Save Changes'
                                  : (isSub
                                      ? 'Create Sub-organisation'
                                      : 'Create Organisation')),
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
