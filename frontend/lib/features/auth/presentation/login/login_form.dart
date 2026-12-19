import 'package:firebase_auth/firebase_auth.dart'
    show FirebaseAuth, FirebaseAuthException;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/business_category_screen.dart';
import 'package:saark_bms_frontend/features/operations/presentation/operations_portal_screen.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residential_portal_screen.dart';
import 'google_onboarding_screen.dart';
import 'google_sign_in_button.dart';
import 'login_theme.dart';
import 'role_selector.dart';

class LoginForm extends StatefulWidget {
  final Future<void> Function(LoginPortalRole role)? onGoogleSignIn;

  const LoginForm({
    super.key,
    this.onGoogleSignIn,
  });

  @override
  State<LoginForm> createState() => _LoginFormState();
}

class _LoginFormState extends State<LoginForm> {
  final _formKey = GlobalKey<FormState>();
  final _userCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _userFocus = FocusNode();
  final _passFocus = FocusNode();
  final _submitFocus = FocusNode();

  LoginPortalRole _selectedRole = LoginPortalRole.business;
  bool _obscure = true;
  bool _loading = false;
  bool _googleLoading = false;
  bool _btnHovered = false;
  String? _error;

  bool get _isBusy => _loading || _googleLoading;

  @override
  void dispose() {
    _userCtrl.dispose();
    _passCtrl.dispose();
    _userFocus.dispose();
    _passFocus.dispose();
    _submitFocus.dispose();
    super.dispose();
  }

  LoginRoleConfig get _activeConfig => LoginRoleConfig.of(_selectedRole);

  Future<void> _submit() async {
    if (_isBusy) return;
    if (!_formKey.currentState!.validate()) return;

    setState(() {
      _error = null;
      _loading = true;
    });

    final auth = context.read<AuthProvider>();
    final portal = _activeConfig.portalKey;
    final category = _activeConfig.categoryKey;

    try {
      await auth.loginWithCategory(
        _userCtrl.text.trim(),
        _passCtrl.text,
        portal: portal,
        category: category,
      );
    } on GoogleOnboardingRequired catch (onboarding) {
      if (mounted) {
        await Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => GoogleOnboardingScreen(contextData: onboarding),
          ),
        );
      }
    } catch (e) {
      var message = e.toString().replaceFirst('Exception: ', '');
      if (e is WorkspaceSelectionRequired && mounted) {
        final selected = await _promptWorkspaceSelection(e.assignments);
        if (selected != null && mounted) {
          try {
            await auth.loginWithCategory(
              _userCtrl.text.trim(),
              _passCtrl.text,
              portal: portal,
              category: category,
              assignmentId: selected,
            );
            return;
          } catch (retryError) {
            message = retryError.toString().replaceFirst('Exception: ', '');
          }
        }
      }
      if (mounted) {
        setState(() => _error = message);
      }
    } finally {
      if (mounted) {
        setState(() => _loading = false);
      }
    }
  }

  Future<String?> _promptWorkspaceSelection(List<dynamic> assignments) {
    return showDialog<String>(
      context: context,
      builder: (ctx) => SimpleDialog(
        title: const Text('Choose authorised workspace'),
        children: assignments
            .map(
              (a) => SimpleDialogOption(
                onPressed: () => Navigator.pop(ctx, a['id']?.toString()),
                child: Text(
                  a['flatId'] != null
                      ? 'Society ${a['societyId'] ?? ''} · Flat ${a['flatId']}'
                      : 'Workspace ${a['societyId'] ?? a['organisationId'] ?? a['id'] ?? ''}',
                ),
              ),
            )
            .toList(),
      ),
    );
  }

  String _formatGoogleError(Object e) {
    if (e is FirebaseAuthException) {
      switch (e.code) {
        case 'popup-closed-by-user':
        case 'cancelled-popup-request':
          return 'Google sign-in was cancelled.';
        case 'popup-blocked':
          return 'Sign-in popup was blocked by your browser. Please allow popups and try again.';
        case 'account-exists-with-different-credential':
          return 'This email uses password login. Please sign in with your email and password.';
        default:
          return e.message ?? 'Google sign-in failed (${e.code}).';
      }
    }
    return e.toString().replaceFirst('Exception: ', '');
  }

  void _showErrorSnackBar(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(message),
          behavior: SnackBarBehavior.floating,
          backgroundColor: const Color(0xFFB91C1C),
        ),
      );
  }

  Future<void> _submitGoogle() async {
    if (_isBusy) return;
    setState(() {
      _error = null;
      _googleLoading = true;
    });

    final portal = _activeConfig.portalKey;
    final category = _activeConfig.categoryKey;

    try {
      if (widget.onGoogleSignIn != null) {
        await widget.onGoogleSignIn!(_selectedRole);
        return;
      }

      final auth = context.read<AuthProvider>();
      await auth.signInWithGoogle(category: category);
    } on GoogleOnboardingRequired catch (onboarding) {
      if (mounted) {
        await Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => GoogleOnboardingScreen(contextData: onboarding),
          ),
        );
      }
    } catch (e) {
      if (e is WorkspaceSelectionRequired && mounted && widget.onGoogleSignIn == null) {
        final selected = await _promptWorkspaceSelection(e.assignments);
        if (selected != null && mounted) {
          try {
            await context.read<AuthProvider>().signInWithGoogle(
                  portal: portal,
                  assignmentId: selected,
                );
            return;
          } catch (retryError) {
            final retryMsg = _formatGoogleError(retryError);
            if (mounted) {
              setState(() => _error = retryMsg);
              _showErrorSnackBar(retryMsg);
            }
            return;
          }
        }
      }
      final msg = _formatGoogleError(e);
      if (mounted) {
        setState(() => _error = msg);
        _showErrorSnackBar(msg);
      }
    } finally {
      if (mounted) {
        setState(() => _googleLoading = false);
      }
    }
  }

  void _openDedicatedPortal() {
    Widget destination;
    switch (_selectedRole) {
      case LoginPortalRole.business:
        destination = const BusinessCategoryScreen();
      case LoginPortalRole.residential:
        destination = const ResidentialPortalScreen();
      case LoginPortalRole.operations:
        destination = const OperationsPortalScreen();
    }
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => destination),
    );
  }

  Future<void> _showForgotPasswordDialog() async {
    final prefill = _userCtrl.text.trim().contains('@')
        ? _userCtrl.text.trim()
        : '';
    final emailCtrl = TextEditingController(text: prefill);
    String? dialogError;
    bool sending = false;
    bool sent = false;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) {
          return AlertDialog(
            shape:
                RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            title: Text(
              'Reset your password',
              style: LoginTypography.display(
                18,
                color: LoginPalette.textDark,
              ),
            ),
            content: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 380),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    sent
                        ? 'If ${emailCtrl.text.trim()} is registered in Firebase Auth, a reset link has been sent. Contact your SAARK administrator if you sign in with a local username.'
                        : 'Enter your registered Firebase email to receive a password reset link, or contact your SAARK administrator.',
                    style: LoginTypography.body(13.5, height: 1.45),
                  ),
                  if (!sent) ...[
                    const SizedBox(height: 16),
                    TextField(
                      controller: emailCtrl,
                      keyboardType: TextInputType.emailAddress,
                      decoration: _fieldDecoration(
                        label: 'Registered email address',
                        prefixIcon: Icons.mail_outline_rounded,
                      ),
                    ),
                  ],
                  if (dialogError != null) ...[
                    const SizedBox(height: 10),
                    Text(
                      dialogError!,
                      style: LoginTypography.body(
                        12,
                        color: const Color(0xFFDC2626),
                      ),
                    ),
                  ],
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(),
                child: Text(sent ? 'Done' : 'Cancel'),
              ),
              if (!sent)
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: LoginPalette.tealPrimary,
                  ),
                  onPressed: sending
                      ? null
                      : () async {
                          final email = emailCtrl.text.trim();
                          if (!RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')
                              .hasMatch(email)) {
                            setDialogState(
                              () => dialogError = 'Enter a valid email address',
                            );
                            return;
                          }
                          setDialogState(() {
                            sending = true;
                            dialogError = null;
                          });
                          try {
                            await FirebaseAuth.instance
                                .sendPasswordResetEmail(email: email);
                            setDialogState(() {
                              sent = true;
                              sending = false;
                            });
                          } catch (err) {
                            setDialogState(() {
                              sending = false;
                              dialogError = err.toString();
                            });
                          }
                        },
                  child: Text(sending ? 'Sending...' : 'Send reset link'),
                ),
            ],
          );
        },
      ),
    );
    emailCtrl.dispose();
  }

  InputDecoration _fieldDecoration({
    required String label,
    required IconData prefixIcon,
    Widget? suffixIcon,
  }) {
    return InputDecoration(
      labelText: label,
      labelStyle: LoginTypography.body(13.5, color: LoginPalette.textMuted),
      floatingLabelStyle: LoginTypography.body(
        13,
        weight: FontWeight.w600,
        color: LoginPalette.tealPrimary,
      ),
      filled: true,
      fillColor: LoginPalette.surfaceLight,
      prefixIcon: Icon(prefixIcon, size: 19, color: LoginPalette.textMuted),
      suffixIcon: suffixIcon,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: LoginPalette.borderLight, width: 1),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide:
            const BorderSide(color: LoginPalette.tealPrimary, width: 1.8),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: Color(0xFFEF4444), width: 1.2),
      ),
      focusedErrorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: Color(0xFFEF4444), width: 1.8),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final config = _activeConfig;
    final compactCard = MediaQuery.sizeOf(context).width < 460;

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: LoginPalette.borderLight, width: 1),
        boxShadow: [
          BoxShadow(
            color: LoginPalette.textDark.withValues(alpha: 0.05),
            blurRadius: 28,
            offset: const Offset(0, 12),
          ),
          BoxShadow(
            color: LoginPalette.textDark.withValues(alpha: 0.03),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      padding: EdgeInsets.all(compactCard ? 24 : 40),
      child: Form(
        key: _formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Welcome back',
              style: LoginTypography.display(
                28,
                weight: FontWeight.w700,
                color: LoginPalette.textDark,
                letterSpacing: -0.6,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              'Sign in to your SAARK workspace.',
              style: LoginTypography.body(
                14,
                color: LoginPalette.textMuted,
              ),
            ),
            const SizedBox(height: 24),
            RoleSelector(
              selectedRole: _selectedRole,
              onRoleSelected: (role) {
                if (_isBusy || role == _selectedRole) return;
                setState(() {
                  _selectedRole = role;
                  _error = null;
                });
              },
            ),
            const SizedBox(height: 16),
            AnimatedSwitcher(
              duration: const Duration(milliseconds: 240),
              switchInCurve: Curves.easeOutCubic,
              switchOutCurve: Curves.easeInCubic,
              transitionBuilder: (child, anim) {
                return FadeTransition(
                  opacity: anim,
                  child: SlideTransition(
                    position: Tween<Offset>(
                      begin: const Offset(0, 0.04),
                      end: Offset.zero,
                    ).animate(anim),
                    child: child,
                  ),
                );
              },
              child: Column(
                key: ValueKey(_selectedRole),
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: LoginPalette.surfaceLight,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: LoginPalette.borderLight),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          config.helperText,
                          style: LoginTypography.body(
                            12.5,
                            color: LoginPalette.textMuted,
                            height: 1.45,
                          ),
                        ),
                        const SizedBox(height: 8),
                        InkWell(
                          onTap: _openDedicatedPortal,
                          borderRadius: BorderRadius.circular(8),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 2),
                            child: Row(
                              children: [
                                Icon(
                                  config.secondaryPortalIcon,
                                  size: 15,
                                  color: LoginPalette.tealPrimary,
                                ),
                                const SizedBox(width: 6),
                                Flexible(
                                  child: Text(
                                    config.secondaryPortalLabel,
                                    style: LoginTypography.body(
                                      12.5,
                                      weight: FontWeight.w600,
                                      color: LoginPalette.tealPrimary,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 4),
                                const Icon(
                                  Icons.arrow_forward_rounded,
                                  size: 14,
                                  color: LoginPalette.tealPrimary,
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 22),
                  Text(
                    config.sectionHeader,
                    style: LoginTypography.body(
                      13,
                      weight: FontWeight.w600,
                      color: LoginPalette.textMuted,
                      letterSpacing: 0.75,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            TextFormField(
              controller: _userCtrl,
              focusNode: _userFocus,
              textInputAction: TextInputAction.next,
              keyboardType: TextInputType.emailAddress,
              autocorrect: false,
              onFieldSubmitted: (_) =>
                  FocusScope.of(context).requestFocus(_passFocus),
              decoration: _fieldDecoration(
                label: 'Email or username',
                prefixIcon: Icons.person_outline_rounded,
              ),
              validator: (v) {
                final trimmed = v?.trim() ?? '';
                if (trimmed.isEmpty) {
                  return 'Please enter your email or username';
                }
                if (trimmed.contains(' ')) {
                  return 'Email or username cannot contain spaces';
                }
                if (trimmed.contains('@') &&
                    !RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(trimmed)) {
                  return 'Please enter a valid email address';
                }
                return null;
              },
            ),
            const SizedBox(height: 14),
            TextFormField(
              controller: _passCtrl,
              focusNode: _passFocus,
              textInputAction: TextInputAction.done,
              obscureText: _obscure,
              onFieldSubmitted: (_) => _submit(),
              decoration: _fieldDecoration(
                label: 'Password',
                prefixIcon: Icons.lock_outline_rounded,
                suffixIcon: IconButton(
                  tooltip: _obscure ? 'Show password' : 'Hide password',
                  icon: Icon(
                    _obscure
                        ? Icons.visibility_off_outlined
                        : Icons.visibility_outlined,
                    size: 19,
                    color: LoginPalette.textMuted,
                  ),
                  onPressed: () => setState(() => _obscure = !_obscure),
                ),
              ),
              validator: (v) {
                if (v == null || v.isEmpty) {
                  return 'Please enter your password';
                }
                return null;
              },
            ),
            const SizedBox(height: 6),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                style: TextButton.styleFrom(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                onPressed: _showForgotPasswordDialog,
                child: Text(
                  'Forgot password?',
                  style: LoginTypography.body(
                    12.5,
                    weight: FontWeight.w600,
                    color: LoginPalette.tealPrimary,
                  ),
                ),
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 10),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF2F2),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xFFFECACA)),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(
                      Icons.error_outline_rounded,
                      size: 17,
                      color: Color(0xFFDC2626),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        _error!,
                        style: LoginTypography.body(
                          12.5,
                          weight: FontWeight.w500,
                          color: const Color(0xFFB91C1C),
                          height: 1.35,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 18),
            _buildSignInButton(),
            const SizedBox(height: 18),
            _buildOrDivider(),
            const SizedBox(height: 18),
            GoogleSignInButton(
              isLoading: _googleLoading,
              isDisabled: _isBusy,
              semanticsLabel: 'Continue with Google for ${config.label}',
              onPressed: _submitGoogle,
            ),
            const SizedBox(height: 10),
            AnimatedSwitcher(
              duration: const Duration(milliseconds: 200),
              child: Text(
                config.googleHelperCaption,
                key: ValueKey('google_caption_${config.role}'),
                textAlign: TextAlign.center,
                style: LoginTypography.body(
                  11.5,
                  color: LoginPalette.textMuted,
                  height: 1.35,
                ),
              ),
            ),
            const SizedBox(height: 20),
            const Divider(height: 1, color: LoginPalette.borderLight),
            const SizedBox(height: 16),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Icon(
                  Icons.verified_user_outlined,
                  size: 15,
                  color: LoginPalette.tealPrimary,
                ),
                const SizedBox(width: 7),
                Flexible(
                  child: Text(
                    'TLS Encrypted · Firebase Identity & Role Access',
                    overflow: TextOverflow.ellipsis,
                    style: LoginTypography.body(
                      11.5,
                      weight: FontWeight.w500,
                      color: LoginPalette.textMuted,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildOrDivider() {
    return Row(
      children: [
        const Expanded(
          child: Divider(
            height: 1,
            thickness: 1,
            color: LoginPalette.borderLight,
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Text(
            'OR',
            style: LoginTypography.body(
              12,
              weight: FontWeight.w600,
              color: const Color(0xFF94A3B8),
              letterSpacing: 0.8,
            ),
          ),
        ),
        const Expanded(
          child: Divider(
            height: 1,
            thickness: 1,
            color: LoginPalette.borderLight,
          ),
        ),
      ],
    );
  }

  Widget _buildSignInButton() {
    final disabled = _isBusy;
    return MouseRegion(
      cursor: disabled ? SystemMouseCursors.basic : SystemMouseCursors.click,
      onEnter: (_) => setState(() => _btnHovered = true),
      onExit: (_) => setState(() => _btnHovered = false),
      child: Focus(
        focusNode: _submitFocus,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          height: 52,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            gradient: LinearGradient(
              begin: Alignment.centerLeft,
              end: Alignment.centerRight,
              colors: disabled
                  ? [
                      LoginPalette.tealPrimary.withValues(alpha: 0.55),
                      LoginPalette.tealDeep.withValues(alpha: 0.55),
                    ]
                  : const [
                      LoginPalette.tealAccent,
                      LoginPalette.tealPrimary,
                      LoginPalette.tealDeep,
                    ],
            ),
            boxShadow: disabled
                ? null
                : [
                    BoxShadow(
                      color: LoginPalette.tealPrimary.withValues(
                        alpha: _btnHovered ? 0.36 : 0.22,
                      ),
                      blurRadius: _btnHovered ? 18 : 12,
                      offset: Offset(0, _btnHovered ? 6 : 4),
                    ),
                  ],
          ),
          child: Material(
            color: Colors.transparent,
            borderRadius: BorderRadius.circular(14),
            child: InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: disabled ? null : _submit,
              child: Center(
                child: _loading
                    ? Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2.2,
                              valueColor:
                                  AlwaysStoppedAnimation<Color>(Colors.white),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Text(
                            'Signing in...',
                            style: LoginTypography.body(
                              15,
                              weight: FontWeight.w600,
                              color: Colors.white,
                            ),
                          ),
                        ],
                      )
                    : Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            'Sign in',
                            style: LoginTypography.body(
                              15,
                              weight: FontWeight.w600,
                              color: Colors.white,
                            ),
                          ),
                          const SizedBox(width: 8),
                          const Icon(
                            Icons.arrow_forward_rounded,
                            size: 18,
                            color: Colors.white,
                          ),
                        ],
                      ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
