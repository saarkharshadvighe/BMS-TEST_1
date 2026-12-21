import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/distributor_application_wizard.dart';
import 'login_theme.dart';

class GoogleOnboardingScreen extends StatefulWidget {
  final GoogleOnboardingRequired contextData;

  const GoogleOnboardingScreen({
    super.key,
    required this.contextData,
  });

  @override
  State<GoogleOnboardingScreen> createState() => _GoogleOnboardingScreenState();
}

class _GoogleOnboardingScreenState extends State<GoogleOnboardingScreen> {
  final _tokenCtrl = TextEditingController();
  final _mobileCtrl = TextEditingController();
  final _societyCodeCtrl = TextEditingController();
  late final TextEditingController _nameCtrl;

  List<Map<String, dynamic>> _pendingMemberships = [];
  List<Map<String, dynamic>> _societies = [];
  List<Map<String, dynamic>> _towers = [];
  List<Map<String, dynamic>> _flats = [];

  String? _selectedSocietyId;
  String? _selectedTowerId;
  String? _selectedFlatId;
  String _residentType = 'Owner';

  bool _loadingSocieties = false;
  bool _loadingTowers = false;
  bool _loadingFlats = false;
  bool _busy = false;
  String? _error;
  String? _successMsg;

  bool _showJoinResident = false;
  bool _showTokenForm = false;

  @override
  void initState() {
    super.initState();
    _nameCtrl = TextEditingController(text: widget.contextData.displayName);
    _pendingMemberships = List<Map<String, dynamic>>.from(
      widget.contextData.pendingMemberships,
    );
    _showJoinResident = widget.contextData.eligibleWorkspaces.isEmpty &&
        widget.contextData.selectedCategory == 'residential' &&
        widget.contextData.pendingInvitations.isEmpty;
    _showTokenForm = widget.contextData.pendingInvitations.isNotEmpty;
    if (_showJoinResident) {
      _loadSocieties();
    }
  }

  @override
  void dispose() {
    _tokenCtrl.dispose();
    _mobileCtrl.dispose();
    _societyCodeCtrl.dispose();
    _nameCtrl.dispose();
    super.dispose();
  }

  Future<void> _signOutAndReturn() async {
    await context.read<AuthProvider>().cancelPendingFirebaseSession();
    if (mounted) Navigator.of(context).pop();
  }

  Future<void> _loadSocieties() async {
    if (_societies.isNotEmpty) return;
    setState(() {
      _loadingSocieties = true;
      _error = null;
    });
    try {
      final list =
          await context.read<AuthProvider>().api.get('/residential/societies');
      if (!mounted) return;
      setState(() {
        _societies = (list as List<dynamic>)
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loadingSocieties = false);
    }
  }

  Future<void> _loadTowers(String societyId) async {
    setState(() {
      _selectedSocietyId = societyId;
      _selectedTowerId = null;
      _selectedFlatId = null;
      _towers = [];
      _flats = [];
      _loadingTowers = true;
    });
    try {
      final list = await context
          .read<AuthProvider>()
          .api
          .get('/residential/towers?societyId=$societyId');
      if (!mounted) return;
      setState(() {
        _towers = (list as List<dynamic>)
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loadingTowers = false);
    }
  }

  Future<void> _loadFlats(String towerId) async {
    setState(() {
      _selectedTowerId = towerId;
      _selectedFlatId = null;
      _flats = [];
      _loadingFlats = true;
    });
    try {
      final list = await context
          .read<AuthProvider>()
          .api
          .get('/residential/flats?towerId=$towerId');
      if (!mounted) return;
      setState(() {
        _flats = (list as List<dynamic>)
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loadingFlats = false);
    }
  }

  Future<void> _enterWorkspace(Map<String, dynamic> ws) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await context.read<AuthProvider>().enterFirebaseWorkspace(
            idToken: widget.contextData.idToken,
            portal: ws['portal'].toString(),
            assignmentId: ws['assignmentId']?.toString(),
          );
      if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _activateInvitation() async {
    final token = _tokenCtrl.text.trim();
    if (token.isEmpty) {
      setState(() => _error = 'Please enter your invitation token.');
      return;
    }
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
      _successMsg = null;
    });
    try {
      await context.read<AuthProvider>().activateInvitationWithGoogle(
            idToken: widget.contextData.idToken,
            token: token,
          );
      if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitResidentJoin() async {
    if (_selectedSocietyId == null ||
        _selectedTowerId == null ||
        _selectedFlatId == null ||
        _societyCodeCtrl.text.trim().isEmpty ||
        _nameCtrl.text.trim().isEmpty ||
        _mobileCtrl.text.trim().isEmpty) {
      setState(() => _error =
          'Select society, tower, and flat, and enter the society code, your full name and mobile number.');
      return;
    }
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
      _successMsg = null;
    });
    try {
      final res =
          await context.read<AuthProvider>().registerResidentWithGoogle(
                idToken: widget.contextData.idToken,
                societyId: _selectedSocietyId!,
                societyCode: _societyCodeCtrl.text.trim().toUpperCase(),
                towerId: _selectedTowerId!,
                flatId: _selectedFlatId!,
                residentType: _residentType,
                fullName: _nameCtrl.text.trim(),
                mobile: _mobileCtrl.text.trim(),
              );
      if (!mounted) return;
      setState(() {
        _pendingMemberships.insert(0, {
          'societyName': res['societyName'] ?? 'Society',
          'flatNumber': res['flatNumber'] ?? '',
          'residentType': _residentType,
          'status': res['status'] ?? 'Pending Approval',
        });
        _showJoinResident = false;
        _successMsg =
            'Resident membership submitted for ${res['societyName']} · Flat ${res['flatNumber']}. Waiting for Society Head approval.';
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _categoryLabel(String category) {
    switch (category) {
      case 'business':
        return 'Business';
      case 'residential':
        return 'Residential';
      case 'operations':
        return 'Operations';
      default:
        return category;
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = widget.contextData;
    final workspaces = data.eligibleWorkspaces;
    final invitations = data.pendingInvitations;

    return PopScope(
      onPopInvokedWithResult: (didPop, _) {
        if (didPop && !context.read<AuthProvider>().isAuthenticated) {
          context.read<AuthProvider>().cancelPendingFirebaseSession();
        }
      },
      child: Scaffold(
        backgroundColor: LoginPalette.surfaceLight,
        appBar: AppBar(
          backgroundColor: LoginPalette.navyMid,
          foregroundColor: Colors.white,
          title: Text(
            'Account & Workspace Setup',
            style: LoginTypography.display(17, color: Colors.white),
          ),
          actions: [
            TextButton.icon(
              onPressed: _signOutAndReturn,
              icon: const Icon(Icons.logout_rounded,
                  size: 18, color: LoginPalette.tealBright),
              label: Text(
                'Switch Account',
                style: LoginTypography.body(
                  13,
                  weight: FontWeight.w600,
                  color: LoginPalette.tealBright,
                ),
              ),
            ),
            const SizedBox(width: 8),
          ],
        ),
        body: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 28),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 640),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _buildIdentityCard(data),
                  if (_error != null) ...[
                    const SizedBox(height: 16),
                    _buildAlert(_error!, isError: true),
                  ],
                  if (_successMsg != null) ...[
                    const SizedBox(height: 16),
                    _buildAlert(_successMsg!, isError: false),
                  ],
                  if (workspaces.isNotEmpty) ...[
                    const SizedBox(height: 20),
                    _buildWorkspacesSection(data, workspaces),
                  ],
                  if (invitations.isNotEmpty) ...[
                    const SizedBox(height: 20),
                    _buildPendingInvitationsCard(invitations),
                  ],
                  if (_pendingMemberships.isNotEmpty) ...[
                    const SizedBox(height: 20),
                    _buildPendingMembershipsCard(),
                  ],
                  const SizedBox(height: 20),
                  _buildOnboardingOptionsCard(data),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildIdentityCard(GoogleOnboardingRequired data) {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: LoginPalette.borderLight),
      ),
      child: Row(
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(
              color: LoginPalette.tealPrimary.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(12),
            ),
            child: const Icon(
              Icons.verified_user_rounded,
              color: LoginPalette.tealPrimary,
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  data.displayName.isNotEmpty ? data.displayName : data.email,
                  style: LoginTypography.display(
                    17,
                    color: LoginPalette.textDark,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  data.email,
                  style: LoginTypography.body(13, color: LoginPalette.textMuted),
                ),
              ],
            ),
          ),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(
              color: const Color(0xFFECFDF5),
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: const Color(0xFFA7F3D0)),
            ),
            child: Text(
              'Firebase Verified',
              style: LoginTypography.body(
                11.5,
                weight: FontWeight.w600,
                color: const Color(0xFF047857),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildAlert(String message, {required bool isError}) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isError ? const Color(0xFFFEF2F2) : const Color(0xFFECFDF5),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: isError ? const Color(0xFFFECACA) : const Color(0xFFA7F3D0),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            isError ? Icons.error_outline_rounded : Icons.check_circle_outline,
            size: 18,
            color:
                isError ? const Color(0xFFDC2626) : const Color(0xFF059669),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              message,
              style: LoginTypography.body(
                13,
                weight: FontWeight.w500,
                color: isError
                    ? const Color(0xFFB91C1C)
                    : const Color(0xFF065F46),
                height: 1.4,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildWorkspacesSection(
    GoogleOnboardingRequired data,
    List<Map<String, dynamic>> workspaces,
  ) {
    final matchingCount = workspaces
        .where((w) => w['category']?.toString() == data.selectedCategory)
        .length;

    return Container(
      padding: const EdgeInsets.all(22),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: LoginPalette.borderLight),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'Your Assigned Workspaces',
            style: LoginTypography.display(17, color: LoginPalette.textDark),
          ),
          const SizedBox(height: 6),
          Text(
            matchingCount == 0
                ? 'This account has no workspace in ${_categoryLabel(data.selectedCategory)}, but has active access in the portal(s) below:'
                : 'Select which workspace you want to open:',
            style: LoginTypography.body(13, height: 1.45),
          ),
          const SizedBox(height: 14),
          ...workspaces.map(
            (ws) => Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: LoginPalette.surfaceLight,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: LoginPalette.borderLight),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          (ws['label'] ?? ws['roleLabel'] ?? 'Workspace')
                              .toString(),
                          style: LoginTypography.body(
                            14,
                            weight: FontWeight.w600,
                            color: LoginPalette.textDark,
                          ),
                        ),
                        const SizedBox(height: 3),
                        Text(
                          '${_categoryLabel((ws['category'] ?? '').toString())} · ${(ws['roleLabel'] ?? ws['role'] ?? '').toString()}',
                          style: LoginTypography.body(12),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: LoginPalette.tealPrimary,
                    ),
                    onPressed: _busy ? null : () => _enterWorkspace(ws),
                    child: const Text('Enter'),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildPendingInvitationsCard(List<Map<String, dynamic>> invitations) {
    return Container(
      padding: const EdgeInsets.all(22),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: LoginPalette.tealPrimary.withValues(alpha: 0.45)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Icon(Icons.mark_email_unread_outlined,
                  color: LoginPalette.tealPrimary),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Pending Invitation Found',
                  style:
                      LoginTypography.display(17, color: LoginPalette.textDark),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          ...invitations.map(
            (inv) => Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Text(
                '• ${inv['companyName'] ?? 'Workspace'} — Role: ${inv['role'] ?? ''}',
                style: LoginTypography.body(
                  13.5,
                  weight: FontWeight.w500,
                  color: LoginPalette.textDark,
                ),
              ),
            ),
          ),
          const SizedBox(height: 8),
          Text(
            'Enter your invitation token below to bind this role to your Google account and open your workspace.',
            style: LoginTypography.body(12.5, height: 1.4),
          ),
        ],
      ),
    );
  }

  Widget _buildPendingMembershipsCard() {
    return Container(
      padding: const EdgeInsets.all(22),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFFDE68A)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'Resident Membership Status',
            style: LoginTypography.display(17, color: LoginPalette.textDark),
          ),
          const SizedBox(height: 10),
          ..._pendingMemberships.map(
            (m) {
              final status = (m['status'] ?? 'Pending').toString();
              final rejected = status == 'Rejected';
              return Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: rejected
                      ? const Color(0xFFFEF2F2)
                      : const Color(0xFFFFFBEB),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Flexible(
                          child: Text(
                            '${m['societyName'] ?? 'Society'} · Flat ${m['flatNumber'] ?? ''}',
                            style: LoginTypography.body(
                              13.5,
                              weight: FontWeight.w600,
                              color: LoginPalette.textDark,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          status,
                          style: LoginTypography.body(
                            12,
                            weight: FontWeight.w600,
                            color: rejected
                                ? const Color(0xFFDC2626)
                                : const Color(0xFFD97706),
                          ),
                        ),
                      ],
                    ),
                    if (rejected && (m['rejectionReason'] ?? '').toString().isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          'Reason: ${m['rejectionReason']}',
                          style: LoginTypography.body(
                            12,
                            color: const Color(0xFFB91C1C),
                          ),
                        ),
                      ),
                    if (!rejected)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          'Waiting for your Society Head to approve access.',
                          style: LoginTypography.body(12),
                        ),
                      ),
                  ],
                ),
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _buildOnboardingOptionsCard(GoogleOnboardingRequired data) {
    return Container(
      padding: const EdgeInsets.all(22),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: LoginPalette.borderLight),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            data.eligibleWorkspaces.isEmpty
                ? 'Choose How to Get Started'
                : 'Other Onboarding Actions',
            style: LoginTypography.display(17, color: LoginPalette.textDark),
          ),
          const SizedBox(height: 6),
          Text(
            'SAARK BMS assigns roles through explicit invitations or Society Head / Admin approval.',
            style: LoginTypography.body(13, height: 1.4),
          ),
          const SizedBox(height: 16),

          // Option 1: Join Society as Resident
          _OptionTile(
            icon: Icons.home_work_outlined,
            title: 'Join a Society as Resident',
            subtitle: 'Request flat access (requires Society Head approval).',
            expanded: _showJoinResident,
            onTap: () {
              setState(() => _showJoinResident = !_showJoinResident);
              if (_showJoinResident) _loadSocieties();
            },
          ),
          if (_showJoinResident) _buildJoinSocietyForm(),
          const SizedBox(height: 10),

          // Option 2: Activate Invitation Token
          _OptionTile(
            icon: Icons.vpn_key_outlined,
            title: 'Activate an Invitation Token',
            subtitle:
                'For invited Distributor, Organisation, Builder, Society Head, or Staff.',
            expanded: _showTokenForm,
            onTap: () => setState(() => _showTokenForm = !_showTokenForm),
          ),
          if (_showTokenForm) ...[
            const SizedBox(height: 12),
            TextField(
              controller: _tokenCtrl,
              decoration: const InputDecoration(
                labelText: 'Invitation Token',
                border: OutlineInputBorder(),
                prefixIcon: Icon(Icons.confirmation_number_outlined),
              ),
            ),
            const SizedBox(height: 10),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: LoginPalette.tealPrimary,
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
              onPressed: _busy ? null : _activateInvitation,
              child: Text(_busy ? 'Activating...' : 'Activate & Sign In'),
            ),
          ],
          const SizedBox(height: 10),

          // Option 3: Apply as Distributor
          _OptionTile(
            icon: Icons.hub_outlined,
            title: 'Apply as a Distributor Partner',
            subtitle: 'Submit a company application for Super Admin approval.',
            expanded: false,
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => DistributorApplicationWizard(
                    initialEmail: data.email,
                  ),
                ),
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _buildJoinSocietyForm() {
    return Container(
      margin: const EdgeInsets.only(top: 12, bottom: 4),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: LoginPalette.surfaceLight,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: LoginPalette.borderLight),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_loadingSocieties)
            const LinearProgressIndicator()
          else
            DropdownButtonFormField<String>(
              initialValue: _selectedSocietyId,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Select Society *',
                border: OutlineInputBorder(),
              ),
              items: _societies
                  .map(
                    (s) => DropdownMenuItem<String>(
                      value: s['id'].toString(),
                      child: Text(
                        (s['city'] ?? '').toString().isEmpty
                            ? '${s['name'] ?? ''}'
                            : '${s['name'] ?? ''} (${s['city']})',
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  )
                  .toList(),
              onChanged: (val) {
                if (val != null) _loadTowers(val);
              },
            ),
          const SizedBox(height: 12),
          TextField(
            key: const ValueKey('google-society-code'),
            controller: _societyCodeCtrl,
            textCapitalization: TextCapitalization.characters,
            decoration: const InputDecoration(
              labelText: 'Society code (ask your Society Head) *',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 12),
          if (_loadingTowers)
            const LinearProgressIndicator()
          else
            DropdownButtonFormField<String>(
              initialValue: _selectedTowerId,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Select Tower *',
                border: OutlineInputBorder(),
              ),
              items: _towers
                  .map(
                    (t) => DropdownMenuItem<String>(
                      value: t['id'].toString(),
                      child: Text((t['name'] ?? '').toString()),
                    ),
                  )
                  .toList(),
              onChanged: _selectedSocietyId == null
                  ? null
                  : (val) {
                      if (val != null) _loadFlats(val);
                    },
            ),
          const SizedBox(height: 12),
          if (_loadingFlats)
            const LinearProgressIndicator()
          else
            DropdownButtonFormField<String>(
              initialValue: _selectedFlatId,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Select Flat *',
                border: OutlineInputBorder(),
              ),
              items: _flats
                  .map(
                    (f) => DropdownMenuItem<String>(
                      value: f['id'].toString(),
                      child: Text(
                        'Flat ${f['flatNumber'] ?? ''} (Floor ${f['floorNumber'] ?? ''})',
                      ),
                    ),
                  )
                  .toList(),
              onChanged: _selectedTowerId == null
                  ? null
                  : (val) => setState(() => _selectedFlatId = val),
            ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            initialValue: _residentType,
            decoration: const InputDecoration(
              labelText: 'Resident Type',
              border: OutlineInputBorder(),
            ),
            items: const [
              DropdownMenuItem(value: 'Owner', child: Text('Owner')),
              DropdownMenuItem(value: 'Tenant', child: Text('Tenant')),
              DropdownMenuItem(
                  value: 'Family Member', child: Text('Family Member')),
            ],
            onChanged: (val) {
              if (val != null) setState(() => _residentType = val);
            },
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _nameCtrl,
            decoration: const InputDecoration(
              labelText: 'Full Name *',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _mobileCtrl,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(
              labelText: 'Mobile Number *',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 14),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: LoginPalette.tealPrimary,
              padding: const EdgeInsets.symmetric(vertical: 14),
            ),
            onPressed: _busy ? null : _submitResidentJoin,
            child: Text(_busy ? 'Submitting...' : 'Submit Membership Request'),
          ),
        ],
      ),
    );
  }
}

class _OptionTile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final bool expanded;
  final VoidCallback onTap;

  const _OptionTile({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.expanded,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: expanded
              ? LoginPalette.tealPrimary.withValues(alpha: 0.06)
              : LoginPalette.surfaceLight,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: expanded
                ? LoginPalette.tealPrimary
                : LoginPalette.borderLight,
          ),
        ),
        child: Row(
          children: [
            Icon(icon, color: LoginPalette.tealPrimary, size: 22),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: LoginTypography.body(
                      14,
                      weight: FontWeight.w600,
                      color: LoginPalette.textDark,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    style: LoginTypography.body(12),
                  ),
                ],
              ),
            ),
            Icon(
              expanded
                  ? Icons.keyboard_arrow_up_rounded
                  : Icons.chevron_right_rounded,
              color: LoginPalette.textMuted,
            ),
          ],
        ),
      ),
    );
  }
}
