import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class OperationsPortalScreen extends StatefulWidget {
  const OperationsPortalScreen({super.key, this.startAtLogin = false});

  /// Open directly on the sign-in form (the "/society-head" link sent in the
  /// Society Head credentials email).
  final bool startAtLogin;

  @override
  State<OperationsPortalScreen> createState() => _OperationsPortalScreenState();
}

class _OperationsPortalScreenState extends State<OperationsPortalScreen> {
  late bool _showLogin = widget.startAtLogin;
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _obscure = true;
  bool _loading = false;
  String? _error;

  Future<void> _signIn() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final auth = context.read<AuthProvider>();
    try {
      await auth.login(
        _emailCtrl.text.trim(),
        _passCtrl.text,
        portal: 'society_head',
      );
      if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
    } catch (e) {
      var errorMessage = e.toString();
      if (e is WorkspaceSelectionRequired && mounted) {
        final selectionError = e;
        final selected = await showDialog<String>(
          context: context,
          builder: (ctx) => SimpleDialog(
            title: const Text('Choose society workspace'),
            children: selectionError.assignments.map((a) => SimpleDialogOption(
              onPressed: () => Navigator.pop(ctx, a['id']?.toString()),
              child: Text('Society ${a['societyId'] ?? ''}'),
            )).toList(),
          ),
        );
        if (selected != null && mounted) {
          try {
            await auth.login(_emailCtrl.text.trim(), _passCtrl.text,
                portal: 'society_head', assignmentId: selected);
            if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
            return;
          } catch (retryError) {
            errorMessage = retryError.toString();
          }
        }
      }
      if (mounted) setState(() => _error = errorMessage);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    const navy = Color(0xFF0D2432);
    const teal = Color(0xFF0D9488);

    if (_showLogin) {
      return Scaffold(
        backgroundColor: const Color(0xFFEFF3F7),
        appBar: AppBar(
          backgroundColor: navy,
          foregroundColor: Colors.white,
          title: const Text('Society Head Login'),
          leading: IconButton(
            icon: const Icon(Icons.arrow_back),
            onPressed: () => setState(() => _showLogin = false),
          ),
        ),
        body: Center(
          child: SingleChildScrollView(child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: Card(
              margin: const EdgeInsets.all(24),
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Icon(Icons.admin_panel_settings,
                        color: teal, size: 40),
                    const SizedBox(height: 10),
                    const Text('Society Head Login',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.bold,
                            color: navy)),
                    const Text('Welcome to SAARK Operations.',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: Color(0xFF64748B))),
                    const SizedBox(height: 20),
                    TextField(
                      controller: _emailCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Registered email address',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: _passCtrl,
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
                          style:
                              const TextStyle(color: Colors.red, fontSize: 12)),
                    ],
                    const SizedBox(height: 18),
                    FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: teal,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                      ),
                      onPressed: _loading ? null : _signIn,
                      child: Text(_loading ? 'Signing in...' : 'Sign in'),
                    ),
                    const SizedBox(height: 14),
                    const Text(
                      "Your login is provided by your builder or organisation. Contact them if you can't sign in.",
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                    ),
                  ],
                ),
              ),
            ),
          )),
        ),
      );
    }

    return Scaffold(
      backgroundColor: const Color(0xFFEFF3F7),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: const Text('SAARK Operations'),
      ),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 760),
            child: Column(
              children: [
                const Icon(Icons.settings_applications,
                    color: teal, size: 44),
                const SizedBox(height: 10),
                const Text('SAARK Operations',
                    style: TextStyle(
                        fontSize: 26,
                        fontWeight: FontWeight.bold,
                        color: navy)),
                const Text('Manage your property and infrastructure.',
                    style: TextStyle(color: Color(0xFF64748B))),
                const SizedBox(height: 28),
                LayoutBuilder(
                  builder: (ctx, c) {
                    final wide = c.maxWidth > 600;
                    final card1 = _roleCard(
                      icon: Icons.admin_panel_settings,
                      title: 'Society Head',
                      desc:
                          'Manage society, towers, residents, equipment and staff.',
                      btnColor: teal,
                      onTap: () => setState(() => _showLogin = true),
                    );
                    final card2 = _roleCard(
                      icon: Icons.engineering_outlined,
                      title: 'Worker / Staff',
                      desc:
                          'Manage assigned maintenance and operational tasks.',
                      btnColor: navy,
                      onTap: () => setState(() => _showLogin = true),
                    );
                    if (wide) {
                      return Row(
                        children: [
                          Expanded(child: card1),
                          const SizedBox(width: 16),
                          Expanded(child: card2),
                        ],
                      );
                    }
                    return Column(
                      children: [
                        card1,
                        const SizedBox(height: 16),
                        card2,
                      ],
                    );
                  },
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _roleCard({
    required IconData icon,
    required String title,
    required String desc,
    required Color btnColor,
    required VoidCallback onTap,
  }) {
    return Container(
      padding: const EdgeInsets.all(24),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: btnColor, size: 32),
          const SizedBox(height: 14),
          Text(title,
              style:
                  const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
          const SizedBox(height: 6),
          Text(desc, style: const TextStyle(color: Color(0xFF64748B))),
          const SizedBox(height: 18),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              style: FilledButton.styleFrom(backgroundColor: btnColor),
              onPressed: onTap,
              child: const Text('Sign in'),
            ),
          ),
        ],
      ),
    );
  }
}
