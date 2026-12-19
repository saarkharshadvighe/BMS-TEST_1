import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'core/api_client.dart';
import 'providers/auth_provider.dart';
import 'providers/theme_provider.dart';
import 'providers/branding_provider.dart';
import 'screens/login_screen.dart';
import 'screens/activate_invitation_screen.dart';
import 'screens/operations_portal_screen.dart';
import 'widgets/app_shell.dart';

void main() {
  final apiClient = ApiClient();
  runApp(
    MultiProvider(
      providers: [
        ChangeNotifierProvider(
            create: (_) => AuthProvider(apiClient)..tryRestoreSession()),
        ChangeNotifierProvider(create: (_) => ThemeProvider()),
        ChangeNotifierProxyProvider<AuthProvider, BrandingProvider>(
          create: (_) => BrandingProvider(),
          update: (_, auth, branding) => branding!..bind(auth),
        ),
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
  late final bool _isSocietyHeadRoute;
  late final String? _activationToken;

  @override
  void initState() {
    super.initState();
    final frag = Uri.base.fragment;
    final path = Uri.base.path;
    _isActivateRoute = frag.startsWith('/activate-account') ||
        frag.startsWith('/activate') ||
        path == '/activate' ||
        path == '/activate-account';
    _isSocietyHeadRoute = !_isActivateRoute &&
        (frag.startsWith('/society-head') || path == '/society-head');
    _activationToken = _isActivateRoute
        ? (Uri.base.queryParameters['token'] ??
            Uri.parse(frag).queryParameters['token'])
        : null;
  }

  @override
  Widget build(BuildContext context) {
    final theme = context.watch<ThemeProvider>();
    final auth = context.watch<AuthProvider>();
    final branding = context.watch<BrandingProvider>();
    final primary = branding.primaryColor;
    final light = theme.lightTheme;
    final dark = theme.darkTheme;

    return MaterialApp(
      title: branding.ready ? branding.displayName : 'BMS',
      debugShowCheckedModeBanner: false,
      theme: primary == null ? light : light.copyWith(colorScheme: light.colorScheme.copyWith(primary: primary)),
      darkTheme: primary == null ? dark : dark.copyWith(colorScheme: dark.colorScheme.copyWith(primary: primary)),
      themeMode: theme.isDark ? ThemeMode.dark : ThemeMode.light,
      // Keep the auth-aware root beneath activation and sign-in.
      initialRoute: _isActivateRoute
          ? '/activate-account'
          : (_isSocietyHeadRoute && !auth.isAuthenticated ? '/society-head' : '/'),
      // On the web the browser path (e.g. "/activate-account?token=…" from the
      // invitation email) overrides initialRoute and includes the query string,
      // so a plain `routes` map never matched it: Flutter fell back to "/" and
      // showed whoever was already signed in. Match on the path instead.
      onGenerateRoute: (settings) => activationRouteFor(settings, fallbackToken: _activationToken),
      home: auth.isAuthenticated ? const AppShell() : const LoginScreen(),
    );
  }
}

/// The activation page for "/activate-account" or "/activate" (any query
/// string), the Society Head sign-in for "/society-head", otherwise null. Public for the routing regression test.
Route<dynamic>? activationRouteFor(RouteSettings settings, {String? fallbackToken}) {
  final uri = Uri.tryParse(settings.name ?? '');
  if (uri == null) return null;
  if (uri.path == '/society-head') {
    // Login link from the Society Head credentials email.
    return MaterialPageRoute<void>(
      settings: settings,
      builder: (_) => const OperationsPortalScreen(startAtLogin: true),
    );
  }
  if (uri.path != '/activate-account' && uri.path != '/activate') return null;
  final token = uri.queryParameters['token'] ?? fallbackToken;
  return MaterialPageRoute<void>(
    settings: settings,
    builder: (_) => ActivateInvitationScreen(initialToken: token),
  );
}
