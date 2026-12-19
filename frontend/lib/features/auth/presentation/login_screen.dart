import 'package:flutter/material.dart';
import 'package:saark_bms_frontend/features/auth/presentation/login/branding_panel.dart';
import 'package:saark_bms_frontend/features/auth/presentation/login/login_form.dart';
import 'package:saark_bms_frontend/features/auth/presentation/login/login_theme.dart';

class LoginScreen extends StatelessWidget {
  final Future<void> Function(LoginPortalRole role)? onGoogleSignIn;

  const LoginScreen({super.key, this.onGoogleSignIn});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: LoginPalette.surfaceLight,
      body: LayoutBuilder(
        builder: (context, constraints) {
          final isDesktop = constraints.maxWidth >= 900;
          if (isDesktop) {
            return Row(
              children: [
                const Expanded(
                  flex: 1,
                  child: BrandingPanel(compact: false),
                ),
                Expanded(
                  flex: 1,
                  child: Container(
                    color: LoginPalette.surfaceLight,
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 32,
                        vertical: 32,
                      ),
                      child: ConstrainedBox(
                        constraints: BoxConstraints(
                          minHeight: (constraints.maxHeight - 64)
                              .clamp(0.0, 2000.0),
                        ),
                        child: Center(
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 460),
                            child: LoginForm(onGoogleSignIn: onGoogleSignIn),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            );
          }

          return SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const BrandingPanel(compact: true),
                Center(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 24,
                    ),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 460),
                      child: LoginForm(onGoogleSignIn: onGoogleSignIn),
                    ),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}
