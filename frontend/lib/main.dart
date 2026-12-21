import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/core/config/environment_config.dart';
import 'firebase_options.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/features/auth/presentation/login_screen.dart';
import 'package:saark_bms_frontend/features/auth/presentation/activate_invitation_screen.dart';
import 'package:saark_bms_frontend/app/app_shell.dart';
import 'package:saark_bms_frontend/features/operations/presentation/operations_portal_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // The backend URL must be known before any API or WebSocket client starts.
  try {
    await EnvironmentConfig.load();
  } on EnvironmentConfigError catch (e) {
    debugPrint(e.toString());
    runApp(EnvironmentErrorApp(message: e.message));
    return;
  }
  await Firebase.initializeApp(
    options: DefaultFirebaseOptions.currentPlatform,
  );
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

/// Shown instead of the app when frontend/.env is missing or invalid.
class EnvironmentErrorApp extends StatelessWidget {
  const EnvironmentErrorApp({super.key, required this.message});
  final String message;

  @override
  Widget build(BuildContext context) => MaterialApp(
        debugShowCheckedModeBanner: false,
        home: Scaffold(
          body: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                const Icon(Icons.settings_suggest_outlined, size: 48, color: Colors.redAccent),
                const SizedBox(height: 12),
                const Text('App configuration problem', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                Text(message, textAlign: TextAlign.center),
              ]),
            ),
          ),
        ),
      );
}
