import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'core/api_client.dart';
import 'providers/auth_provider.dart';
import 'providers/theme_provider.dart';
import 'screens/login_screen.dart';
import 'screens/activate_invitation_screen.dart' deferred as activate_screen;
import 'widgets/app_shell.dart' deferred as app_shell;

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
          ? _DeferredRouteLoader(
              loadLibrary: activate_screen.loadLibrary,
              builder: () => activate_screen.ActivateInvitationScreen(
                  initialToken: _activationToken),
            )
          : (auth.isAuthenticated
              ? _DeferredRouteLoader(
                  loadLibrary: app_shell.loadLibrary,
                  builder: () => app_shell.AppShell(),
                )
              : const LoginScreen()),
    );
  }
}

class _DeferredRouteLoader extends StatefulWidget {
  final Future<void> Function() loadLibrary;
  final Widget Function() builder;

  const _DeferredRouteLoader({
    required this.loadLibrary,
    required this.builder,
  });

  @override
  State<_DeferredRouteLoader> createState() => _DeferredRouteLoaderState();
}

class _DeferredRouteLoaderState extends State<_DeferredRouteLoader> {
  late Future<void> _future;

  @override
  void initState() {
    super.initState();
    _future = widget.loadLibrary();
  }

  @override
  void didUpdateWidget(covariant _DeferredRouteLoader oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.loadLibrary != widget.loadLibrary) {
      _future = widget.loadLibrary();
    }
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<void>(
      future: _future,
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.done &&
            !snapshot.hasError) {
          return widget.builder();
        }
        if (snapshot.hasError) {
          return Scaffold(
            body: Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Text('Failed to load workspace module.'),
                  const SizedBox(height: 8),
                  FilledButton(
                    onPressed: () =>
                        setState(() => _future = widget.loadLibrary()),
                    child: const Text('Retry'),
                  ),
                ],
              ),
            ),
          );
        }
        return const Scaffold(
          body: Center(child: CircularProgressIndicator()),
        );
      },
    );
  }
}
