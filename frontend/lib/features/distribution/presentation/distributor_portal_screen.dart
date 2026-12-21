import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'distributor_application_wizard.dart';
import 'package:saark_bms_frontend/features/auth/presentation/activate_invitation_screen.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/widgets/join_distributor_form.dart';

class DistributorPortalScreen extends StatefulWidget {
  final bool forBuilder;
  const DistributorPortalScreen({super.key, this.forBuilder = false});

  @override
  State<DistributorPortalScreen> createState() =>
      _DistributorPortalScreenState();
}

class _DistributorPortalScreenState extends State<DistributorPortalScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabCtrl;
  final _userCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _obscure = true;
  String? _error;
  bool _busy = false;
  String get _portal => widget.forBuilder ? 'builder' : 'distributor';
  String get _label => widget.forBuilder ? 'Builder' : 'Distributor';

  final _companyCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _regionCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(length: widget.forBuilder ? 1 : 3, vsync: this);
  }

  @override
  void dispose() {
    _tabCtrl.dispose();
    _userCtrl.dispose();
    _passCtrl.dispose();
    _companyCtrl.dispose();
    _emailCtrl.dispose();
    _regionCtrl.dispose();
    super.dispose();
  }

  Future<void> _signIn() async {
    if (_busy) return;
    if (_userCtrl.text.trim().isEmpty || _passCtrl.text.isEmpty) {
      setState(() => _error = 'Enter your username or email and password.');
      return;
    }
    setState(() { _error = null; _busy = true; });
    final auth = context.read<AuthProvider>();
    try {
      await auth.login(
        _userCtrl.text.trim(),
        _passCtrl.text,
        portal: _portal,
      );
      if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
    } catch (e) {
      var errorMessage = e.toString();
      if (e is WorkspaceSelectionRequired && mounted) {
        final selectionError = e;
        final selected = await showDialog<String>(
          context: context,
          builder: (ctx) => SimpleDialog(
            title: Text('Choose $_portal workspace'),
            children: selectionError.assignments.map((a) => SimpleDialogOption(
              onPressed: () => Navigator.pop(ctx, a['id']?.toString()),
              child: Text('$_label ${a[widget.forBuilder ? 'builderId' : 'distributorId'] ?? ''}'),
            )).toList(),
          ),
        );
        if (selected == null) return;
        if (mounted) {
          try {
            await auth.login(_userCtrl.text.trim(), _passCtrl.text,
                portal: _portal, assignmentId: selected);
            if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
            return;
          } catch (retryError) {
            errorMessage = retryError.toString();
          }
        }
      }
      if (mounted) setState(() => _error = errorMessage);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    const navy = Color(0xFF0B202D);
    const teal = Color(0xFF0D9488);
    final wide = MediaQuery.of(context).size.width > 820;

    final leftPanel = Container(
      color: navy,
      padding: const EdgeInsets.all(40),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.apartment_rounded, color: Color(0xFF5EEAD4), size: 28),
              SizedBox(width: 10),
              Text('SAARK BMS',
                  style: TextStyle(
                      color: Colors.white,
                      fontSize: 20,
                      fontWeight: FontWeight.bold)),
            ],
          ),
          const Spacer(),
          const Text(
            'Grow your business\nwith SAARK.',
            style: TextStyle(
                color: Colors.white,
                fontSize: 32,
                fontWeight: FontWeight.bold,
                height: 1.2),
          ),
          const SizedBox(height: 14),
          const Text(
            'Manage your business network, infrastructure and customers from a single platform.',
            style: TextStyle(color: Color(0xFF94A3B8), fontSize: 15),
          ),
          const SizedBox(height: 32),
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: const Color(0xFF142D3B),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                  color: const Color(0xFF5EEAD4).withValues(alpha: 0.25)),
            ),
            child: const Row(
              children: [
                Icon(Icons.hub_outlined, color: Color(0xFF5EEAD4), size: 32),
                SizedBox(width: 14),
                Expanded(
                  child: Text(
                    'Distributor → Organisations & Builders → Societies',
                    style: TextStyle(color: Colors.white, fontSize: 13),
                  ),
                ),
              ],
            ),
          ),
          const Spacer(),
          const Text(
            'Authorised distributor network.',
            style: TextStyle(color: Color(0xFF64748B), fontSize: 12),
          ),
        ],
      ),
    );

    final rightPanel = Container(
      color: Colors.white,
      padding: const EdgeInsets.all(40),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextButton.icon(
                onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.arrow_back, size: 16),
                label: Text('Business / $_label'),
              ),
              const SizedBox(height: 8),
              Text('$_label portal',
                  style: TextStyle(
                      fontSize: 26,
                      fontWeight: FontWeight.bold,
                      color: navy)),
              const SizedBox(height: 16),
              TabBar(
                controller: _tabCtrl,
                labelColor: teal,
                unselectedLabelColor: const Color(0xFF64748B),
                indicatorColor: teal,
                tabs: [
                  const Tab(text: 'Sign in'),
                  if (!widget.forBuilder) const Tab(text: 'Apply'),
                  if (!widget.forBuilder) const Tab(text: 'Join a Distributor'),
                ],
              ),
              const SizedBox(height: 20),
              SizedBox(
                height: 340,
                child: TabBarView(
                  controller: _tabCtrl,
                  children: [
                    ListView(
                      padding: EdgeInsets.zero,
                      children: [
                        TextField(
                          controller: _userCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Username or email',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 14),
                        TextField(
                          controller: _passCtrl,
                          onSubmitted: (_) => _signIn(),
                          obscureText: _obscure,
                          decoration: InputDecoration(
                            labelText: 'Password',
                            border: const OutlineInputBorder(),
                            suffixIcon: IconButton(
                              icon: Icon(_obscure
                                  ? Icons.visibility_off
                                  : Icons.visibility),
                              onPressed: () =>
                                  setState(() => _obscure = !_obscure),
                            ),
                          ),
                        ),
                        if (_error != null) ...[
                          const SizedBox(height: 10),
                          Text(_error!,
                              style: const TextStyle(
                                  color: Colors.red, fontSize: 12)),
                        ],
                        const SizedBox(height: 18),
                        FilledButton(
                          style: FilledButton.styleFrom(
                            backgroundColor: teal,
                            padding: const EdgeInsets.symmetric(vertical: 14),
                          ),
                          onPressed: _busy ? null : _signIn,
                          child: const Text('Sign in'),
                        ),
                        const SizedBox(height: 12),
                        TextButton(
                          onPressed: () {
                            Navigator.of(context).push(
                              MaterialPageRoute(
                                builder: (_) =>
                                    const ActivateInvitationScreen(),
                              ),
                            );
                          },
                          child: const Text('Activate invitation'),
                        ),
                      ],
                    ),
                    if (!widget.forBuilder) ListView(
                      padding: EdgeInsets.zero,
                      children: [
                        const Text(
                          'Apply to become a SAARK Distributor.',
                          style: TextStyle(fontSize: 12.5, color: Color(0xFF64748B)),
                        ),
                        const SizedBox(height: 10),
                        TextField(
                          controller: _companyCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Company name',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _emailCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Business email',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _regionCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Operating region',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          'Note: Distributor access requires SAARK approval.',
                          style:
                              TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                        ),
                        const SizedBox(height: 16),
                        FilledButton(
                          style: FilledButton.styleFrom(
                            backgroundColor: teal,
                            padding: const EdgeInsets.symmetric(vertical: 14),
                          ),
                          onPressed: () {
                            Navigator.of(context).push(
                              MaterialPageRoute(
                                builder: (_) => DistributorApplicationWizard(
                                  initialCompany: _companyCtrl.text.trim(),
                                  initialEmail: _emailCtrl.text.trim(),
                                  initialRegion: _regionCtrl.text.trim(),
                                ),
                              ),
                            );
                          },
                          child: const Text('Start application'),
                        ),
                      ],
                    ),
                    if (!widget.forBuilder)
                      JoinDistributorForm(
                        onBackToSignIn: () => _tabCtrl.animateTo(0),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );

    return Scaffold(
      body: wide && !widget.forBuilder && MediaQuery.sizeOf(context).height >= 650
          ? Row(
              children: [
                Expanded(flex: 5, child: leftPanel),
                Expanded(flex: 6, child: rightPanel),
              ],
            )
          : SingleChildScrollView(child: rightPanel),
    );
  }
}
