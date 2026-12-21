import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';

/// Plain type label for a business row from `/organisations` or `/builders`
/// (tagged with `_kind`).
String businessTypeLabel(Map<String, dynamic> b) {
  if (b['_kind'] == 'BUILDER') {
    return (b['parentBuilderId'] != null || b['isSubBuilder'] == true) ? 'Sub-builder' : 'Builder';
  }
  return (b['parentOrganisationId'] != null || b['isSubOrganisation'] == true)
      ? 'Sub-organisation'
      : 'Organisation';
}

/// Plain-word administrator status for a business row.
String businessAdminStatusLabel(Object? status) => switch (status?.toString()) {
      'active' => 'Administrator active',
      'pending' || 'invited' => 'Invite pending',
      'replacement_pending' => 'Replacement pending',
      _ => 'No administrator',
    };

/// Who may open Invite Administrator: the Distributor (new or existing
/// business) and Super Admin (existing businesses). Organisation and Builder
/// workspaces never invite administrators.
bool canInviteAdministrators(AuthProvider auth) => auth.isSuperAdmin || auth.isDistributorOversight;

/// The single Invite Administrator entry point (list pages, Overview, People
/// & Access, Invitations). For the Distributor it opens on "New business"
/// (business + administrator together, the only way it adds a business), with
/// [businessType] pre-selected when given; [existingBusinessId] opens on
/// "Existing business" with that row selected. Returns true when something
/// was created or sent; callers refresh on any close.
Future<bool> showInviteAdministratorDialog(
  BuildContext context, {
  String? businessType,
  String? existingBusinessId,
}) async {
  final distributor = context.read<AuthProvider>().isDistributorOversight;
  final changed = await showDialog<bool>(
    context: context,
    builder: (_) => BusinessOnboardingDialog(
      existingOnly: !distributor,
      initialNewBusiness: existingBusinessId == null,
      initialBusinessType: businessType,
      initialExistingBusinessId: existingBusinessId,
    ),
  );
  return changed == true;
}

class BusinessOnboardingDialog extends StatefulWidget {
  final bool initialNewBusiness;
  final String? initialBusinessType;
  final String? initialExistingBusinessId;
  /// Opened from "Invite Administrator": existing businesses of the signed-in
  /// branch only (no new-business option).
  final bool existingOnly;

  const BusinessOnboardingDialog({
    super.key,
    this.initialNewBusiness = true,
    this.initialBusinessType,
    this.initialExistingBusinessId,
    this.existingOnly = false,
  });

  @override
  State<BusinessOnboardingDialog> createState() =>
      _BusinessOnboardingDialogState();
}

class _BusinessOnboardingDialogState extends State<BusinessOnboardingDialog> {
  int _step = 0; // 0: Business, 1: Administrator, 2: Review, 3: Result
  bool _isNewBusiness = true;
  bool _loadingInit = true;
  bool _submitting = false;
  String? _serverError;

  List<Map<String, dynamic>> _allowedTypes = [];
  String? _selectedType;

  List<Map<String, dynamic>> _existingBusinesses = [];
  String _existingSearch = '';
  Map<String, dynamic>? _selectedExisting;
  /// Type filter for the existing-business list: null (all), ORGANISATION or BUILDER.
  String? _existingKindFilter;

  // Step 1: New business fields
  final _bizName = TextEditingController();
  final _bizEmail = TextEditingController();
  final _bizPhone = TextEditingController();
  final _bizCity = TextEditingController();
  String? _bizState = 'Maharashtra';
  final _bizAddress = TextEditingController();
  final _bizGstin = TextEditingController();
  final _bizRera = TextEditingController();

  // Step 2: Admin fields
  final _adminName = TextEditingController();
  final _adminEmail = TextEditingController();
  final _adminMobile = TextEditingController();
  final _adminDesignation = TextEditingController();

  final Map<String, String?> _fieldErrors = {};

  // Result state
  String? _resultEmailStatus;
  String? _resultInvitationId;
  String? _resultBusinessName;
  bool _changed = false;

  static const _states = [
    'Maharashtra',
    'Karnataka',
    'Gujarat',
    'Delhi',
    'Tamil Nadu',
    'Telangana',
    'Uttar Pradesh',
    'West Bengal',
    'Rajasthan',
    'Madhya Pradesh',
  ];

  @override
  void initState() {
    super.initState();
    _isNewBusiness = widget.existingOnly ? false : widget.initialNewBusiness;
    _loadInitial();
  }

  @override
  void dispose() {
    for (final c in [
      _bizName,
      _bizEmail,
      _bizPhone,
      _bizCity,
      _bizAddress,
      _bizGstin,
      _bizRera,
      _adminName,
      _adminEmail,
      _adminMobile,
      _adminDesignation,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _loadInitial() async {
    setState(() {
      _loadingInit = true;
      _serverError = null;
    });
    final api = context.read<AuthProvider>().api;
    // Each source is optional: e.g. a Sub-builder admin has no business types
    // to create, and Invite Administrator does not need them at all.
    Future<List<Map<String, dynamic>>> list(String path, String kind) async {
      try {
        return List<Map<String, dynamic>>.from(
          ((await api.get(path)) as List? ?? []).map((e) => {...Map<String, dynamic>.from(e as Map), '_kind': kind}),
        );
      } catch (_) {
        return [];
      }
    }

    try {
      var types = <Map<String, dynamic>>[];
      Object? typesError;
      if (!widget.existingOnly) {
        try {
          final res = await api.get('/admin/invitations/allowed-business-types');
          types = List<Map<String, dynamic>>.from(
            ((res as Map)['types'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)),
          );
        } catch (e) {
          typesError = e;
        }
      }
      final orgs = await list('/organisations', 'ORGANISATION');
      final builders = await list('/builders', 'BUILDER');
      if (!mounted) return;
      setState(() {
        _allowedTypes = types;
        final firstAllowed = types.where((t) => t['allowed'] == true).toList();
        // The type is a required choice: pre-selected only when the caller
        // named one (e.g. the Organisations page) or only one is allowed.
        if (widget.initialBusinessType != null &&
            firstAllowed.any((t) => t['type'] == widget.initialBusinessType)) {
          _selectedType = widget.initialBusinessType;
        } else {
          _selectedType = firstAllowed.length == 1 ? firstAllowed.first['type']?.toString() : null;
        }
        // Sub-organisations and Sub-builders have no login: they are managed
        // by their parent, so only lead businesses can get an administrator.
        _existingBusinesses = [...orgs, ...builders]
            .where((b) => !const {'Sub-organisation', 'Sub-builder'}.contains(businessTypeLabel(b)))
            .toList()
          ..sort((a, b) {
            final byType = _typeOrder(a).compareTo(_typeOrder(b));
            if (byType != 0) return byType;
            return (a['name'] ?? '').toString().toLowerCase().compareTo((b['name'] ?? '').toString().toLowerCase());
          });
        if (widget.initialExistingBusinessId != null) {
          _selectedExisting = _existingBusinesses.cast<Map<String, dynamic>?>().firstWhere(
                (b) => b?['id']?.toString() == widget.initialExistingBusinessId,
                orElse: () => null,
              );
        }
        // Only the generic entry point depends on the type list.
        if (typesError != null && _isNewBusiness) {
          _serverError = typesError.toString();
        }
        _loadingInit = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _serverError = e.toString();
        _loadingInit = false;
      });
    }
  }

  String get _title => 'Invite Administrator';

  String get _subtitle => widget.existingOnly
          ? 'Choose a business in your branch, then its administrator.'
          : _isNewBusiness
              ? 'Add a new business and invite its administrator together.'
              : 'Re-invite or replace the administrator of an existing business.';

  String _plainRole() {
    if (_isNewBusiness) {
      return switch (_selectedType) {
        'ORGANISATION' => 'Organisation administrator',
        'SUB_ORGANISATION' => 'Sub-organisation administrator',
        'BUILDER' => 'Builder administrator',
        'SUB_BUILDER' => 'Sub-builder administrator',
        _ => 'Business administrator',
      };
    }
    if (_selectedExisting?['_kind'] == 'BUILDER') {
      return _selectedExisting?['parentBuilderId'] != null
          ? 'Sub-builder administrator'
          : 'Builder administrator';
    }
    return _selectedExisting?['parentOrganisationId'] != null
        ? 'Sub-organisation administrator'
        : 'Organisation administrator';
  }

  static int _typeOrder(Map<String, dynamic> b) => const {
        'Organisation': 0,
        'Sub-organisation': 1,
        'Builder': 2,
        'Sub-builder': 3,
      }[businessTypeLabel(b)]!;

  bool get _selectedHasAdmin {
    final status = _selectedExisting?['adminStatus']?.toString();
    return status == 'active' || status == 'replacement_pending';
  }

  bool _isValidEmail(String v) => RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(v.trim());
  bool _isValidPhone(String v) => RegExp(r'^\d{10}$').hasMatch(v.trim());

  bool _validateStep1() {
    final errs = <String, String?>{};
    if (_isNewBusiness) {
      if (_selectedType == null) errs['type'] = 'Select a business type';
      if (_bizName.text.trim().isEmpty) errs['bizName'] = 'Business name is required';
      if (!_isValidEmail(_bizEmail.text)) errs['bizEmail'] = 'Enter a valid business email';
      if (!_isValidPhone(_bizPhone.text)) errs['bizPhone'] = 'Enter a 10-digit phone number';
      if (_bizCity.text.trim().isEmpty) errs['bizCity'] = 'City is required';
      if (_bizState == null || _bizState!.isEmpty) errs['bizState'] = 'State is required';
    } else {
      if (_selectedExisting == null) errs['existing'] = 'Select a business';
    }
    setState(() {
      _fieldErrors
        ..clear()
        ..addAll(errs);
      _serverError = null;
    });
    return errs.isEmpty;
  }

  bool _validateStep2() {
    final errs = <String, String?>{};
    if (_adminName.text.trim().isEmpty) errs['adminName'] = 'Full name is required';
    if (!_isValidEmail(_adminEmail.text)) errs['adminEmail'] = 'Enter a valid work email';
    if (!_isValidPhone(_adminMobile.text)) errs['adminMobile'] = 'Enter a 10-digit mobile number';
    setState(() {
      _fieldErrors
        ..clear()
        ..addAll(errs);
      _serverError = null;
    });
    return errs.isEmpty;
  }

  Future<void> _submit() async {
    setState(() {
      _submitting = true;
      _serverError = null;
    });
    final api = context.read<AuthProvider>().api;
    try {
      dynamic res;
      if (_isNewBusiness) {
        res = await api.post('/admin/invitations/create-business-with-admin', {
          'businessType': _selectedType,
          'business': {
            'name': _bizName.text.trim(),
            'email': _bizEmail.text.trim(),
            'phone': _bizPhone.text.trim(),
            'city': _bizCity.text.trim(),
            'state': _bizState,
            if (_bizAddress.text.trim().isNotEmpty) 'address': _bizAddress.text.trim(),
            if (_bizGstin.text.trim().isNotEmpty) 'gstin': _bizGstin.text.trim(),
            if (_selectedType == 'BUILDER' && _bizRera.text.trim().isNotEmpty)
              'rera': _bizRera.text.trim(),
          },
          'admin': {
            'fullName': _adminName.text.trim(),
            'email': _adminEmail.text.trim(),
            'mobile': _adminMobile.text.trim(),
            if (_adminDesignation.text.trim().isNotEmpty)
              'designation': _adminDesignation.text.trim(),
          },
        });
      } else {
        res = await api.post('/admin/invitations/invite-admin-to-existing-business', {
          'businessType': _selectedExisting!['_kind'],
          'businessId': _selectedExisting!['id'],
          'fullName': _adminName.text.trim(),
          'email': _adminEmail.text.trim(),
          'mobile': _adminMobile.text.trim(),
          if (_adminDesignation.text.trim().isNotEmpty)
            'designation': _adminDesignation.text.trim(),
          // An active administrator stays until the new one activates.
          if (_selectedHasAdmin) 'replace': true,
        });
      }
      if (!mounted) return;
      final map = Map<String, dynamic>.from(res as Map);
      setState(() {
        _changed = true;
        _resultEmailStatus = map['invitationEmailStatus']?.toString() ?? 'sent';
        _resultInvitationId = (map['invitation'] as Map?)?['id']?.toString();
        _resultBusinessName = _isNewBusiness
            ? _bizName.text.trim()
            : _selectedExisting?['name']?.toString() ?? 'Business';
        _step = 3;
        _submitting = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _serverError = e.toString();
        _submitting = false;
      });
    }
  }

  Future<void> _retrySend() async {
    if (_resultInvitationId == null) return;
    setState(() {
      _submitting = true;
      _serverError = null;
    });
    try {
      final res = await context
          .read<AuthProvider>()
          .api
          .post('/admin/invitations/$_resultInvitationId/resend', {});
      if (!mounted) return;
      final map = Map<String, dynamic>.from(res as Map);
      setState(() {
        _resultEmailStatus = map['emailSendStatus']?.toString() ?? 'sent';
        _submitting = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _serverError = e.toString();
        _submitting = false;
      });
    }
  }

  void _resetForAnother() {
    for (final c in [
      _bizName,
      _bizEmail,
      _bizPhone,
      _bizCity,
      _bizAddress,
      _bizGstin,
      _bizRera,
      _adminName,
      _adminEmail,
      _adminMobile,
      _adminDesignation,
    ]) {
      c.clear();
    }
    setState(() {
      _step = 0;
      _selectedExisting = null;
      _fieldErrors.clear();
      _serverError = null;
      // The chosen business type stays selected for the next one.
    });
  }

  @override
  Widget build(BuildContext context) {
    final brand = context.watch<BrandingProvider>();
    final currentBiz =
        brand.companyName.isNotEmpty ? brand.companyName : 'Current Workspace';
    final narrow = MediaQuery.of(context).size.width < 680;

    return Dialog(
      insetPadding: EdgeInsets.all(narrow ? 12 : 24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 680, maxHeight: 740),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(_title,
                            key: const ValueKey('onboarding-title'),
                            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                        Text(_subtitle,
                            style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                      ],
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: const Color(0xFFE6FFFA),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text('Under $currentBiz',
                        style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                            color: Color(0xFF0F766E))),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              if (_step < 3)
                Row(
                  children: [
                    _stepChip(0, '1. Business'),
                    const SizedBox(width: 8),
                    _stepChip(1, '2. Administrator'),
                    const SizedBox(width: 8),
                    _stepChip(2, '3. Review'),
                  ],
                ),
              const Divider(height: 20),
              if (_serverError != null)
                Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFCE5E5),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(_serverError!,
                      style: const TextStyle(color: Color(0xFFB42318), fontSize: 12)),
                ),
              Flexible(
                child: _loadingInit
                    ? const Center(child: CircularProgressIndicator())
                    : SingleChildScrollView(
                        child: switch (_step) {
                          0 => _buildStep1(narrow),
                          1 => _buildStep2(narrow, currentBiz),
                          2 => _buildStep3(),
                          _ => _buildResult(),
                        },
                      ),
              ),
              const SizedBox(height: 14),
              if (_step < 3)
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    TextButton(
                      onPressed: _submitting
                          ? null
                          : () {
                              if (_step == 0) {
                                Navigator.pop(context, _changed);
                              } else {
                                setState(() => _step--);
                              }
                            },
                      child: Text(_step == 0 ? 'Cancel' : 'Back'),
                    ),
                    FilledButton(
                      onPressed: _submitting
                          ? null
                          : () {
                              if (_step == 0 && _validateStep1()) {
                                setState(() => _step = 1);
                              } else if (_step == 1 && _validateStep2()) {
                                setState(() => _step = 2);
                              } else if (_step == 2) {
                                _submit();
                              }
                            },
                      child: _submitting
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(
                                  strokeWidth: 2, color: Colors.white),
                            )
                          : Text(_step == 2
                              ? (_isNewBusiness
                                  ? 'Add business and send invite'
                                  : 'Send invite')
                              : 'Continue'),
                    ),
                  ],
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _stepChip(int idx, String label) {
    final active = _step == idx;
    final done = _step > idx;
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 8),
        decoration: BoxDecoration(
          color: active
              ? const Color(0xFF0D9488)
              : (done ? const Color(0xFFCCFBF1) : const Color(0xFFF1F5F9)),
          borderRadius: BorderRadius.circular(6),
        ),
        child: Text(
          label,
          textAlign: TextAlign.center,
          style: TextStyle(
            fontSize: 11.5,
            fontWeight: FontWeight.w600,
            color: active
                ? Colors.white
                : (done ? const Color(0xFF0F766E) : const Color(0xFF64748B)),
          ),
        ),
      ),
    );
  }

  Widget _buildStep1(bool narrow) {
    final query = _existingSearch.trim().toLowerCase();
    final filtered = _existingBusinesses.where((b) {
      if (_existingKindFilter != null && b['_kind'] != _existingKindFilter) return false;
      if (query.isEmpty) return true;
      final n = (b['name'] ?? '').toString().toLowerCase();
      final c = (b['city'] ?? '').toString().toLowerCase();
      return n.contains(query) || c.contains(query);
    }).toList();
    int countOf(String? kind) =>
        _existingBusinesses.where((b) => kind == null || b['_kind'] == kind).length;

    final showToggle = !widget.existingOnly;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (showToggle) SegmentedButton<bool>(
          key: const ValueKey('onboarding-mode'),
          segments: const [
            ButtonSegment(value: true, label: Text('New business', key: ValueKey('onboarding-mode-new'))),
            ButtonSegment(value: false, label: Text('Existing business', key: ValueKey('onboarding-mode-existing'))),
          ],
          selected: {_isNewBusiness},
          onSelectionChanged: (s) => setState(() {
            _isNewBusiness = s.first;
            _fieldErrors.clear();
          }),
        ),
        if (showToggle) const SizedBox(height: 12),
        if (_isNewBusiness) ...[
          const Text('Business type *', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: Color(0xFF334155))),
          const SizedBox(height: 6),
          if (narrow)
            Column(children: [
              for (final t in _allowedTypes) Padding(padding: const EdgeInsets.only(bottom: 8), child: _typeCard(t)),
            ])
          else
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              for (var i = 0; i < _allowedTypes.length; i++) ...[
                if (i > 0) const SizedBox(width: 10),
                Expanded(child: _typeCard(_allowedTypes[i])),
              ],
            ]),
          if (_fieldErrors['type'] != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(_fieldErrors['type']!,
                  key: const ValueKey('onboarding-type-error'),
                  style: const TextStyle(color: Colors.red, fontSize: 12)),
            ),
          const SizedBox(height: 12),
          _field(_bizName, 'Business name *', 'bizName'),
          _rowOrCol(narrow, [
            _field(_bizEmail, 'Business email *', 'bizEmail'),
            _field(_bizPhone, 'Business phone * (10 digits)', 'bizPhone'),
          ]),
          _rowOrCol(narrow, [
            _field(_bizCity, 'City *', 'bizCity'),
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: DropdownButtonFormField<String>(
                value: _bizState,
                decoration: InputDecoration(
                  labelText: 'State *',
                  border: const OutlineInputBorder(),
                  errorText: _fieldErrors['bizState'],
                ),
                items: _states
                    .map((s) => DropdownMenuItem(value: s, child: Text(s)))
                    .toList(),
                onChanged: (v) => setState(() => _bizState = v),
              ),
            ),
          ]),
          _field(_bizAddress, 'Office address · Optional', null),
          _rowOrCol(narrow, [
            _field(_bizGstin, 'GSTIN · Optional', null),
            if (_selectedType == 'BUILDER')
              _field(_bizRera, 'RERA registration · Optional', null)
            else
              const SizedBox.shrink(),
          ]),
        ] else ...[
          TextField(
            key: const ValueKey('invite-business-search'),
            decoration: const InputDecoration(
              prefixIcon: Icon(Icons.search),
              hintText: 'Search by name or city',
              border: OutlineInputBorder(),
              isDense: true,
            ),
            onChanged: (v) => setState(() => _existingSearch = v),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            children: [
              for (final f in const [
                (null, 'All'),
                ('ORGANISATION', 'Organisations'),
                ('BUILDER', 'Builders'),
              ])
                FilterChip(
                  key: ValueKey('invite-filter-${f.$1 ?? 'ALL'}'),
                  showCheckmark: false,
                  label: Text('${f.$2} (${countOf(f.$1)})'),
                  selected: _existingKindFilter == f.$1,
                  onSelected: (_) => setState(() => _existingKindFilter = f.$1),
                ),
            ],
          ),
          const SizedBox(height: 8),
          if (filtered.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 16),
              child: Text(
                _existingBusinesses.isEmpty
                    ? 'There are no businesses in your branch yet. Add one first.'
                    : 'No business matches your search.',
                key: const ValueKey('invite-business-empty'),
                style: const TextStyle(fontSize: 12.5, color: Color(0xFF64748B)),
              ),
            )
          else
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 320),
              child: ListView.builder(
                shrinkWrap: true,
                itemCount: filtered.length,
                itemBuilder: (ctx, i) => _businessRow(filtered[i]),
              ),
            ),
          if (_selectedExisting != null && _selectedHasAdmin) ...[
            const SizedBox(height: 8),
            Container(
              key: const ValueKey('invite-replace-note'),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFFEF3C7),
                borderRadius: BorderRadius.circular(6),
              ),
              child: const Row(
                children: [
                  Icon(Icons.info_outline, size: 16, color: Color(0xFFB45309)),
                  SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'This will replace the current administrator after the new one activates.',
                      style: TextStyle(fontSize: 12),
                    ),
                  ),
                ],
              ),
            ),
          ],
          if (_fieldErrors['existing'] != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(_fieldErrors['existing']!,
                  key: const ValueKey('invite-business-error'),
                  style: const TextStyle(color: Colors.red, fontSize: 12)),
            ),
        ],
      ],
    );
  }

  /// One clear choice card per business type (Organisation / Builder).
  Widget _typeCard(Map<String, dynamic> t) {
    final type = t['type']?.toString() ?? '';
    final allowed = t['allowed'] == true;
    final selected = _selectedType == type;
    final label = t['limit'] != null
        ? '${t['label']} (${t['used']}/${t['limit']})'
        : (t['label']?.toString() ?? type);
    final (icon, blurb) = switch (type) {
      'ORGANISATION' => (Icons.corporate_fare_outlined, 'A company that manages builders and their societies.'),
      'BUILDER' => (Icons.engineering_outlined, 'A developer that builds and hands over societies.'),
      'SUB_ORGANISATION' => (Icons.account_tree_outlined, 'A division under your organisation.'),
      _ => (Icons.layers_outlined, 'A business under yours.'),
    };
    const accent = Color(0xFF0D9488);
    return Material(
      color: selected ? const Color(0xFFE6FFFA) : Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: BorderSide(color: selected ? accent : const Color(0xFFE2E8F0), width: selected ? 2 : 1),
      ),
      child: InkWell(
        key: ValueKey('onboarding-type-$type'),
        borderRadius: BorderRadius.circular(10),
        onTap: allowed
            ? () => setState(() {
                  _selectedType = type;
                  _fieldErrors.remove('type');
                })
            : null,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(icon, color: allowed ? accent : const Color(0xFF94A3B8)),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(label, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: allowed ? const Color(0xFF0F172A) : const Color(0xFF94A3B8))),
                const SizedBox(height: 2),
                Text(allowed ? blurb : (t['reason']?.toString() ?? 'Not available'),
                    style: const TextStyle(fontSize: 11.5, color: Color(0xFF64748B))),
              ]),
            ),
            Icon(
              selected ? Icons.radio_button_checked : Icons.radio_button_unchecked,
              key: ValueKey('onboarding-type-radio-$type-${selected ? 'on' : 'off'}'),
              color: selected ? accent : const Color(0xFF94A3B8),
              size: 20,
            ),
          ]),
        ),
      ),
    );
  }

  Widget _businessRow(Map<String, dynamic> b) {
    final id = b['id']?.toString();
    final selected = _selectedExisting?['id']?.toString() == id;
    final city = (b['city'] ?? '').toString().trim();
    final status = b['adminStatus']?.toString();
    final statusColor = switch (status) {
      'active' => const Color(0xFF047857),
      'pending' || 'invited' || 'replacement_pending' => const Color(0xFFB45309),
      _ => const Color(0xFF64748B),
    };
    const accent = Color(0xFF0D9488);
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Material(
        color: selected ? const Color(0xFFE6FFFA) : Colors.white,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(8),
          side: BorderSide(
            color: selected ? accent : const Color(0xFFE2E8F0),
            width: selected ? 2 : 1,
          ),
        ),
        child: InkWell(
          key: ValueKey('invite-business-$id'),
          borderRadius: BorderRadius.circular(8),
          onTap: () => setState(() {
            _selectedExisting = b;
            _fieldErrors.remove('existing');
          }),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            child: Row(
              children: [
                Icon(
                  selected ? Icons.radio_button_checked : Icons.radio_button_unchecked,
                  key: ValueKey('invite-business-radio-$id-${selected ? 'on' : 'off'}'),
                  color: selected ? accent : const Color(0xFF94A3B8),
                  size: 20,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(b['name']?.toString() ?? '',
                          style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                      Text(
                        city.isEmpty ? businessTypeLabel(b) : '${businessTypeLabel(b)} · $city',
                        style: const TextStyle(fontSize: 11.5, color: Color(0xFF64748B)),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Text(businessAdminStatusLabel(status),
                    style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: statusColor)),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildStep2(bool narrow, String currentBiz) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _field(_adminName, 'Full name *', 'adminName'),
        _field(_adminEmail, 'Work email *', 'adminEmail'),
        _rowOrCol(narrow, [
          _field(_adminMobile, 'Mobile * (10 digits)', 'adminMobile'),
          _field(_adminDesignation, 'Designation · Optional', null),
        ]),
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: const Color(0xFFF1F5F9),
            borderRadius: BorderRadius.circular(6),
          ),
          child: Text(
            "They'll get an email from $currentBiz via SAARK BMS to set their own password. The link works on phone or computer and stays valid for 7 days. You never see or share their password.",
            style: const TextStyle(fontSize: 12, color: Color(0xFF475569)),
          ),
        ),
      ],
    );
  }

  Widget _buildStep3() {
    final bizName = _isNewBusiness
        ? _bizName.text.trim()
        : (_selectedExisting?['name']?.toString() ?? '');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Business', style: TextStyle(fontWeight: FontWeight.w700)),
                    TextButton(onPressed: () => setState(() => _step = 0), child: const Text('Edit')),
                  ],
                ),
                Text('Name: $bizName'),
                Text('Role: ${_plainRole()}'),
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Administrator', style: TextStyle(fontWeight: FontWeight.w700)),
                    TextButton(onPressed: () => setState(() => _step = 1), child: const Text('Edit')),
                  ],
                ),
                Text('Name: ${_adminName.text.trim()}'),
                Text('Email: ${_adminEmail.text.trim()}'),
                Text('Mobile: ${_adminMobile.text.trim()}'),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildResult() {
    final sent = _resultEmailStatus == 'sent';
    return Column(
      children: [
        Icon(
          sent ? Icons.check_circle : Icons.warning_amber_rounded,
          color: sent ? const Color(0xFF0D9488) : const Color(0xFFD97706),
          size: 48,
        ),
        const SizedBox(height: 10),
        Text(
          sent
              ? 'Invitation sent to ${_adminEmail.text.trim()}.'
              : '$_resultBusinessName was added',
          key: const ValueKey('onboarding-result-title'),
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 6),
        Text(
          sent
              ? (_isNewBusiness || !_selectedHasAdmin
                  ? '$_resultBusinessName will become Active when ${_adminName.text.trim()} sets up their account.'
                  : '${_adminName.text.trim()} takes over as administrator of $_resultBusinessName when they set up their account.')
              : "The invitation email to ${_adminEmail.text.trim()} couldn't be sent.",
          key: const ValueKey('onboarding-result-detail'),
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 13, color: Color(0xFF64748B)),
        ),
        if (sent) ...[
          const SizedBox(height: 4),
          const Text('The link stays valid for 7 days.', style: TextStyle(fontSize: 12, color: Color(0xFF94A3B8))),
        ],
        const SizedBox(height: 16),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            if (!sent)
              FilledButton(
                onPressed: _submitting ? null : _retrySend,
                child: const Text('Retry sending'),
              )
            else ...[
              OutlinedButton(key: const ValueKey('onboarding-add-another'), onPressed: _resetForAnother, child: const Text('Add another')),
              const SizedBox(width: 10),
              FilledButton(
                key: const ValueKey('onboarding-done'),
                onPressed: () => Navigator.pop(context, _changed),
                child: const Text('Done'),
              ),
            ],
          ],
        ),
      ],
    );
  }

  Widget _field(TextEditingController c, String label, String? errKey) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: TextField(
        controller: c,
        onChanged: errKey == null
            ? null
            : (_) {
                if (_fieldErrors[errKey] != null) {
                  setState(() => _fieldErrors.remove(errKey));
                }
              },
        decoration: InputDecoration(
          labelText: label,
          border: const OutlineInputBorder(),
          isDense: true,
          errorText: errKey != null ? _fieldErrors[errKey] : null,
        ),
      ),
    );
  }

  Widget _rowOrCol(bool narrow, List<Widget> children) {
    if (narrow) return Column(children: children);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(child: children[0]),
        const SizedBox(width: 10),
        Expanded(child: children[1]),
      ],
    );
  }
}
