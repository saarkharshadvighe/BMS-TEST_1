import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'core/api_client.dart';
import 'providers/auth_provider.dart';
import 'providers/theme_provider.dart';
import 'screens/login_screen.dart';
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

class SaarkBmsApp extends StatelessWidget {
  const SaarkBmsApp({super.key});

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
      home: auth.isAuthenticated ? const AppShell() : const LoginScreen(),
    );
  }
}
