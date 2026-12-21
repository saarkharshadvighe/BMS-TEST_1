import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';

class OrganisationPortalScreen extends StatefulWidget {
  const OrganisationPortalScreen({super.key});
  @override
  State<OrganisationPortalScreen> createState() => _OrganisationPortalScreenState();
}

class _OrganisationPortalScreenState extends State<OrganisationPortalScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs;
  final _loginEmail = TextEditingController();
  final _loginPassword = TextEditingController();
  final _name = TextEditingController();
  final _fullName = TextEditingController();
  final _email = TextEditingController();
  final _username = TextEditingController();
  final _password = TextEditingController();
  String? _error;
  bool _loading = false;

  @override
  void initState() { super.initState(); _tabs = TabController(length: 2, vsync: this); }
  @override
  void dispose() { _tabs.dispose(); for (final c in [_loginEmail,_loginPassword,_name,_fullName,_email,_username,_password]) { c.dispose(); } super.dispose(); }

  Future<void> _signIn() async {
    setState(() { _loading = true; _error = null; });
    try { await context.read<AuthProvider>().login(_loginEmail.text.trim(), _loginPassword.text, portal: 'organisation'); if (mounted) Navigator.of(context).popUntil((r) => r.isFirst); }
    catch (e) { if (mounted) setState(() => _error = e.toString()); }
    finally { if (mounted) setState(() => _loading = false); }
  }

  /// Plain-language checks before sign-up; the backend rules are unchanged.
  String? _signUpProblem() {
    if (_name.text.trim().isEmpty) return 'Enter the organisation name';
    if (_fullName.text.trim().isEmpty) return 'Enter your full name';
    if (!RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(_email.text.trim())) return 'Enter a valid email';
    if (RegExp(r'\s').hasMatch(_username.text.trim())) return "Username can't contain spaces";
    if (_password.text.length < 12) return 'Password must be at least 12 characters';
    return null;
  }

  Future<void> _register() async {
    final problem = _signUpProblem();
    if (problem != null) { setState(() => _error = problem); return; }
    setState(() { _loading = true; _error = null; });
    try {
      await context.read<AuthProvider>().api.post('/organisations/register', {
        'name': _name.text.trim(), 'fullName': _fullName.text.trim(), 'email': _email.text.trim(),
        'username': _username.text.trim(), 'password': _password.text,
      });
      if (mounted) { _loginEmail.text = _email.text.trim(); _tabs.animateTo(0); ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Organisation registered. Sign in to continue.'))); }
    } catch (e) {
      // Backend messages (e.g. "Email or username already exists") are plain;
      // anything else (network/parsing) gets a plain sentence, not a stack text.
      if (mounted) setState(() => _error = e is ApiException ? e.message : "Couldn't create the organisation. Check your connection and try again.");
    }
    finally { if (mounted) setState(() => _loading = false); }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: const Color(0xFFF1F5F9),
    appBar: AppBar(backgroundColor: const Color(0xFF0B202D), foregroundColor: Colors.white, title: const Text('SAARK Organisation Portal')),
    // Scrolls so the card never overflows when the on-screen keyboard is open (Android).
    body: Center(child: SingleChildScrollView(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 460), child: Card(margin: const EdgeInsets.all(24), child: Padding(padding: const EdgeInsets.all(28), child: Column(mainAxisSize: MainAxisSize.min, children: [
      const Text('Organisation workspace', style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold)),
      const SizedBox(height: 12), TabBar(controller: _tabs, tabs: const [Tab(text: 'Sign in'), Tab(text: 'Sign up')]),
      const SizedBox(height: 20), SizedBox(height: 410, child: TabBarView(controller: _tabs, children: [_signInForm(), _signUpForm()])),
      if (_error != null) Text(_error!, style: const TextStyle(color: Colors.red, fontSize: 12)),
    ])))))),
  );

  Widget _field(TextEditingController c, String label, {bool password = false}) => Padding(padding: const EdgeInsets.only(bottom: 12), child: TextField(controller: c, obscureText: password, decoration: InputDecoration(labelText: label, border: const OutlineInputBorder())));
  Widget _signInForm() => Column(children: [_field(_loginEmail, 'Email or username'), _field(_loginPassword, 'Password', password: true), const Spacer(), SizedBox(width: double.infinity, child: FilledButton(onPressed: _signIn, child: Text('Sign in')))]);
  // Five fields and the button fit the 410px panel; the list still scrolls if text is enlarged.
  Widget _signUpForm() => ListView(padding: EdgeInsets.zero, children: [_field(_name, 'Organisation name'), _field(_fullName, 'Administrator full name'), _field(_email, 'Email'), _field(_username, 'Username'), _field(_password, 'Password (12+ characters)', password: true), SizedBox(width: double.infinity, child: FilledButton(onPressed: _loading ? null : _register, child: Text('Create Organisation')))]);
}
