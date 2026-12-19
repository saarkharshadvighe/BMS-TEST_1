import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'firebase_options.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/features/auth/presentation/login_screen.dart';
import 'package:saark_bms_frontend/features/auth/presentation/activate_invitation_screen.dart';
import 'package:saark_bms_frontend/app/app_shell.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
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
      initialRoute: _isActivateRoute ? '/activate-account' : '/',
      routes: {
        '/activate-account': (_) =>
            ActivateInvitationScreen(initialToken: _activationToken),
      },
      home: auth.isAuthenticated ? const AppShell() : const LoginScreen(),
    );
  }
}
