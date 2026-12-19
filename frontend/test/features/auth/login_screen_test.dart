import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/auth/presentation/login/google_onboarding_screen.dart';
import 'package:saark_bms_frontend/features/auth/presentation/login/login_theme.dart';
import 'package:saark_bms_frontend/features/auth/presentation/login_screen.dart';

Widget _wrapLogin(
  Size size, {
  Future<void> Function(LoginPortalRole role)? onGoogleSignIn,
}) {
  return MultiProvider(
    providers: [
      ChangeNotifierProvider(create: (_) => AuthProvider(ApiClient())),
    ],
    child: MaterialApp(
      home: MediaQuery(
        data: MediaQueryData(size: size),
        child: LoginScreen(onGoogleSignIn: onGoogleSignIn),
      ),
    ),
  );
}

void main() {
  testWidgets('LoginScreen renders without overflow across breakpoints',
      (WidgetTester tester) async {
    const sizes = [
      Size(360, 800),
      Size(768, 1024),
      Size(900, 760),
      Size(1280, 800),
    ];

    for (final size in sizes) {
      await tester.binding.setSurfaceSize(size);
      await tester.pumpWidget(_wrapLogin(size));
      await tester.pumpAndSettle();

      expect(find.text('Welcome back'), findsOneWidget);
      expect(find.text('OR'), findsOneWidget);
      expect(find.text('Continue with Google'), findsOneWidget);
      expect(tester.takeException(), isNull);
    }

    await tester.binding.setSurfaceSize(null);
  });

  testWidgets('Role selector updates header, Google caption, and validates form',
      (WidgetTester tester) async {
    const desktop = Size(1280, 800);
    await tester.binding.setSurfaceSize(desktop);
    await tester.pumpWidget(_wrapLogin(desktop));
    await tester.pumpAndSettle();

    expect(find.text('BUSINESS PORTAL SIGN-IN'), findsOneWidget);
    expect(
      find.text(
        'Sign in with your mapped Business Google account or activate an invitation.',
      ),
      findsOneWidget,
    );

    await tester.tap(find.text('Residential'));
    await tester.pumpAndSettle();
    expect(find.text('RESIDENT HOMEOWNER SIGN-IN'), findsOneWidget);
    expect(
      find.text(
        'Sign in with Google to enter your flat or request society membership.',
      ),
      findsOneWidget,
    );

    await tester.tap(find.text('Operations'));
    await tester.pumpAndSettle();
    expect(find.text('SOCIETY HEAD & OPERATIONS SIGN-IN'), findsOneWidget);

    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Please enter your email or username'), findsOneWidget);
    expect(find.text('Please enter your password'), findsOneWidget);

    await tester.binding.setSurfaceSize(null);
  });

  testWidgets(
      'Google Sign-In passes selected role, shows loading, and handles failures gracefully',
      (WidgetTester tester) async {
    const desktop = Size(1280, 900);
    await tester.binding.setSurfaceSize(desktop);

    LoginPortalRole? invokedRole;
    final completer = Completer<void>();

    await tester.pumpWidget(
      _wrapLogin(
        desktop,
        onGoogleSignIn: (role) {
          invokedRole = role;
          return completer.future;
        },
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Operations'));
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.text('Continue with Google'));
    await tester.tap(find.text('Continue with Google'));
    await tester.pump();

    expect(invokedRole, LoginPortalRole.operations);
    expect(find.text('Connecting to Google...'), findsOneWidget);

    completer.completeError(Exception('Google sign-in was cancelled.'));
    await tester.pumpAndSettle();

    expect(find.text('Continue with Google'), findsOneWidget);
    expect(find.text('Google sign-in was cancelled.'), findsWidgets);

    await tester.binding.setSurfaceSize(null);
  });

  testWidgets('GoogleOnboardingScreen shows transparent workspaces, invitations, and status',
      (WidgetTester tester) async {
    const desktop = Size(1024, 800);
    await tester.binding.setSurfaceSize(desktop);

    final data = GoogleOnboardingRequired(
      idToken: 'test-token',
      email: 'alice@gmail.com',
      displayName: 'Alice Sharma',
      status: 'active',
      selectedCategory: 'business',
      eligibleWorkspaces: const [
        {
          'portal': 'residential',
          'category': 'residential',
          'role': 'viewer',
          'roleLabel': 'Resident',
          'assignmentId': 'assign-1',
          'label': 'Green Valley Society · Flat A-402',
        },
      ],
      pendingMemberships: const [
        {
          'societyName': 'Green Valley Society',
          'flatNumber': 'B-101',
          'residentType': 'Owner',
          'status': 'Pending Approval',
        },
      ],
      pendingInvitations: const [
        {
          'id': 'inv-1',
          'companyName': 'Acme Distributors',
          'role': 'distributor_admin',
        },
      ],
    );

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider(create: (_) => AuthProvider(ApiClient())),
        ],
        child: MaterialApp(
          home: GoogleOnboardingScreen(contextData: data),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Alice Sharma'), findsOneWidget);
    expect(find.text('alice@gmail.com'), findsOneWidget);
    expect(find.text('Green Valley Society · Flat A-402'), findsOneWidget);
    expect(find.text('Pending Invitation Found'), findsOneWidget);
    expect(find.text('Pending Approval'), findsOneWidget);
    expect(tester.takeException(), isNull);

    await tester.binding.setSurfaceSize(null);
  });
}
