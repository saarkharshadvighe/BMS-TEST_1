import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../utils/form_validators.dart';
import 'business_category_screen.dart';
import 'residential_portal_screen.dart';
import 'operations_portal_screen.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _userCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  String _portal = 'Business'; // 'Business' | 'Residential' | 'Operations'
  bool _obscure = true;
  bool _rememberMe = true;
  bool _loading = false;
  String? _error;

  String get _portalDesc {
    switch (_portal) {
      case 'Residential':
        return 'For flat owners, tenants and household members.';
      case 'Operations':
        return 'For society heads, technicians and maintenance staff.';
      default:
        return 'For administrators, distributors, organisations and builders.';
    }
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _error = null;
      _loading = true;
    });
    try {
      await context.read<AuthProvider>().login(
            _userCtrl.text.trim(),
            _passCtrl.text,
            portal: 'platform_admin',
          );
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    const navy = Color(0xFF0B202D);
    const teal = Color(0xFF0D9488);
    final wide = MediaQuery.of(context).size.width > 820;

    final leftPanel = Container(
      color: navy,
      padding: const EdgeInsets.all(44),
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
            'Intelligent buildings.\nConnected communities.',
            style: TextStyle(
                color: Colors.white,
                fontSize: 32,
                fontWeight: FontWeight.bold,
                height: 1.2),
          ),
          const SizedBox(height: 14),
          const Text(
            'Manage infrastructure, people and operations from one unified platform.',
            style: TextStyle(color: Color(0xFF94A3B8), fontSize: 15),
          ),
          const SizedBox(height: 24),
          SizedBox(
            height: 150,
            width: double.infinity,
            child: CustomPaint(painter: _BuildingOutlinePainter()),
          ),
          const SizedBox(height: 20),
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
                Icon(Icons.verified_user_outlined,
                    color: Color(0xFF5EEAD4), size: 28),
                SizedBox(width: 12),
                Text('Secure. Scalable. Connected.',
                    style: TextStyle(
                        color: Colors.white, fontWeight: FontWeight.w500)),
              ],
            ),
          ),
          const Spacer(),
          const Text(
            'Powered by SAARK Exploration Pvt. Ltd.',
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
          child: Form(
            key: _formKey,
            autovalidateMode: AutovalidateMode.onUserInteraction,
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Welcome back',
                    style: TextStyle(
                        fontSize: 26, fontWeight: FontWeight.bold, color: navy)),
                const SizedBox(height: 4),
                const Text('Sign in to your SAARK workspace.',
                    style: TextStyle(color: Color(0xFF64748B))),
                const SizedBox(height: 20),
                // Portal selector
                Container(
                  padding: const EdgeInsets.all(4),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF1F5F9),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Row(
                    children: [
                      _portalBtn('Business', Icons.business),
                      _portalBtn('Residential', Icons.home_outlined),
                      _portalBtn('Operations', Icons.build_outlined),
                    ],
                  ),
                ),
                const SizedBox(height: 10),
                Text(_portalDesc,
                    style: const TextStyle(
                        fontSize: 12, color: Color(0xFF64748B))),
                const SizedBox(height: 20),
                TextFormField(
                  controller: _userCtrl,
                  keyboardType: TextInputType.emailAddress,
                  textInputAction: TextInputAction.next,
                  autofillHints: const [AutofillHints.username, AutofillHints.email],
                  autocorrect: false,
                  decoration: const InputDecoration(
                    labelText: 'Email or username',
                    prefixIcon: Icon(Icons.person_outline, size: 20),
                    border: OutlineInputBorder(),
                  ),
                  validator: AppValidators.loginIdentifier,
                ),
                const SizedBox(height: 14),
                TextFormField(
                  controller: _passCtrl,
                  obscureText: _obscure,
                  textInputAction: TextInputAction.done,
                  autofillHints: const [AutofillHints.password],
                  onFieldSubmitted: (_) => _loading ? null : _submit(),
                  decoration: InputDecoration(
                    labelText: 'Password',
                    prefixIcon: const Icon(Icons.lock_outline, size: 20),
                    border: const OutlineInputBorder(),
                    suffixIcon: IconButton(
                      icon: Icon(
                          _obscure ? Icons.visibility_off : Icons.visibility),
                      onPressed: () => setState(() => _obscure = !_obscure),
                    ),
                  ),
                  validator: (v) =>
                      v == null || v.isEmpty ? 'Required' : null,
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Checkbox(
                      value: _rememberMe,
                      onChanged: (v) =>
                          setState(() => _rememberMe = v ?? true),
                    ),
                    const Text('Remember me', style: TextStyle(fontSize: 13)),
                  ],
                ),
                if (_error != null) ...[
                  const SizedBox(height: 8),
                  Text(_error!,
                      style: const TextStyle(color: Colors.red, fontSize: 12)),
                ],
                const SizedBox(height: 12),
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: teal,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                  ),
                  onPressed: _loading ? null : _submit,
                  child: Text(_loading ? 'Signing in...' : 'Sign in'),
                ),
              ],
            ),
          ),
        ),
      ),
    );

    return Scaffold(
      body: wide
          ? Row(
              children: [
                Expanded(flex: 5, child: leftPanel),
                Expanded(flex: 6, child: rightPanel),
              ],
            )
          : SingleChildScrollView(child: rightPanel),
    );
  }

  Widget _portalBtn(String label, IconData icon) {
    final selected = _portal == label;
    const teal = Color(0xFF0D9488);
    return Expanded(
      child: InkWell(
        borderRadius: BorderRadius.circular(8),
        onTap: () {
          if (label == 'Business') {
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const BusinessCategoryScreen(),
              ),
            );
          } else if (label == 'Residential') {
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const ResidentialPortalScreen(),
              ),
            );
          } else if (label == 'Operations') {
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const OperationsPortalScreen(),
              ),
            );
          } else {
            setState(() => _portal = label);
          }
        },
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 10),
          decoration: BoxDecoration(
            color: selected ? Colors.white : Colors.transparent,
            borderRadius: BorderRadius.circular(8),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon,
                  size: 16,
                  color: selected ? teal : const Color(0xFF64748B)),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  label,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: selected ? FontWeight.bold : FontWeight.w500,
                    color: selected ? teal : const Color(0xFF64748B),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _BuildingOutlinePainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final linePaint = Paint()
      ..color = const Color(0xFF5EEAD4).withValues(alpha: 0.45)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.5;

    final nodePaint = Paint()
      ..color = const Color(0xFF5EEAD4)
      ..style = PaintingStyle.fill;

    // Three architectural building silhouettes
    final b1 = Rect.fromLTWH(20, size.height * 0.35, 65, size.height * 0.65);
    final b2 = Rect.fromLTWH(95, size.height * 0.12, 85, size.height * 0.88);
    final b3 = Rect.fromLTWH(190, size.height * 0.28, 70, size.height * 0.72);
    canvas.drawRect(b1, linePaint);
    canvas.drawRect(b2, linePaint);
    canvas.drawRect(b3, linePaint);

    // Connected IoT nodes
    final p1 = Offset(b1.center.dx, b1.top - 12);
    final p2 = Offset(b2.center.dx, b2.top - 12);
    final p3 = Offset(b3.center.dx, b3.top - 12);
    canvas.drawLine(p1, p2, linePaint);
    canvas.drawLine(p2, p3, linePaint);
    canvas.drawCircle(p1, 4, nodePaint);
    canvas.drawCircle(p2, 5, nodePaint);
    canvas.drawCircle(p3, 4, nodePaint);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
