import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'core/api_client.dart';
import 'providers/auth_provider.dart';
import 'providers/theme_provider.dart';
import 'screens/login_screen.dart';
import 'screens/activate_invitation_screen.dart';
import 'widgets/app_shell.dart';

void main() {
  final apiClient = ApiClient();
  runApp(
    MultiProvider(
      providers: [
        ChangeNotifierProvider(
            create: (_) => AuthProvider(apiClient)..tryRestoreSession()),
        ChangeNotifierProvider(create: (_) => ThemeProvider()),
      ],
      child: const SaarkBmsApp(),
    ),
  );
}

class SaarkBmsApp extends StatefulWidget {
  const SaarkBmsApp({super.key});

  @override
  State<SaarkBmsApp> createState() => _SaarkBmsAppState();
}

class _SaarkBmsAppState extends State<SaarkBmsApp> {
  late final bool _isActivateRoute;
  late final String? _activationToken;

  @override
  void initState() {
    super.initState();
    final frag = Uri.base.fragment;
    _isActivateRoute = frag.startsWith('/activate-account');
    _activationToken =
        _isActivateRoute ? Uri.parse(frag).queryParameters['token'] : null;
  }

  @override
  Widget build(BuildContext context) {
    final theme = context.watch<ThemeProvider>();
    final auth = context.watch<AuthProvider>();

    return MaterialApp(
      title: 'SAARK BMS',
      debugShowCheckedModeBanner: false,
      theme: theme.lightTheme,
      darkTheme: theme.darkTheme,
      themeMode: theme.isDark ? ThemeMode.dark : ThemeMode.light,
      home: _isActivateRoute
          ? ActivateInvitationScreen(initialToken: _activationToken)
          : (auth.isAuthenticated ? const AppShell() : const LoginScreen()),
    );
  }
}
