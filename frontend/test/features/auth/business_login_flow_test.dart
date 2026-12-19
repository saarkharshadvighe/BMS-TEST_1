import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/auth/presentation/activate_invitation_screen.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/business_category_screen.dart';
import 'package:saark_bms_frontend/app/app_shell.dart';
import 'package:saark_bms_frontend/features/auth/presentation/login_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/builder_shell.dart';

class _Api extends ApiClient {
  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async =>
      {'role': 'distributor_admin', 'companyName': 'Demo'};
}

class _Auth extends AuthProvider {
  _Auth() : super(_Api());
  String? selected;
  @override
  Future<void> login(String usernameOrEmail, String password,
      {required String portal, String? assignmentId}) async {
    selected = portal;
    notifyListeners();
  }
}

void main() {
  testWidgets('Empty admin form and Business entry on mobile', (t) async {
    await t.binding.setSurfaceSize(const Size(360, 720));
    addTearDown(() => t.binding.setSurfaceSize(null));
    await t.pumpWidget(const MaterialApp(home: LoginScreen()));
    for (final field in t.widgetList<EditableText>(find.byType(EditableText))) {
      expect(field.controller.text, isEmpty);
    }
    await t.tap(find.text('Business'));
    await t.pumpAndSettle();
    // The redesigned login form opens the business portals from a link
    // beneath the sign-in card.
    final explore =
        find.text('Explore Distributor, Organisation & Builder Portals');
    await t.ensureVisible(explore);
    await t.tap(explore);
    await t.pumpAndSettle();
    await t.tap(find.text('Distributor'));
    await t.pumpAndSettle();
    expect(find.text('Distributor portal'), findsOneWidget);
  });

  for (final builder in [false, true]) {
    testWidgets('Business sign-in returns to root, builder=$builder',
        (t) async {
      final auth = _Auth();
      await t.pumpWidget(ChangeNotifierProvider<AuthProvider>.value(
        value: auth,
        child: MaterialApp(
          initialRoute: builder ? '/' : '/activate-account',
          routes: {
            '/activate-account': (_) =>
                const ActivateInvitationScreen(initialToken: 'fixture'),
          },
          home: Consumer<AuthProvider>(
              builder: (_, a, child) => auth.selected == null
                  ? const BusinessCategoryScreen()
                  : Text('Signed in as ${auth.selected}')),
        ),
      ));
      await t.pumpAndSettle();
      if (builder) {
        await t.tap(find.text('Builder'));
      } else {
        for (var i = 0; i < 2; i++) {
          await t.enterText(find.byType(TextField).at(i), 'fixture-password');
        }
        await t.ensureVisible(find.byType(Checkbox));
        await t.tap(find.byType(Checkbox));
        await t.pumpAndSettle();
        await t.ensureVisible(find.text('Activate Account'));
        await t.tap(find.text('Activate Account'));
        await t.pumpAndSettle();
        await t.tap(find.text('Continue to Sign In'));
      }
      await t.pumpAndSettle();
      expect(find.text(builder ? 'Builder portal' : 'Distributor portal'),
          findsOneWidget);
      await t.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await t.pumpAndSettle();
      expect(auth.selected, isNull);
      expect(find.text('Enter your username or email and password.'),
          findsOneWidget);
      await t.enterText(find.byType(TextField).at(0), 'fixture');
      await t.enterText(find.byType(TextField).at(1), 'fixture-password');
      await t.testTextInput.receiveAction(TextInputAction.done);
      await t.pumpAndSettle();
      expect(
          find.text(
              builder ? 'Signed in as builder' : 'Signed in as distributor'),
          findsOneWidget);
    });
  }
  test('Builder assignment must be scoped and match the selected portal', () {
    Widget? resolve(String? id) => buildAuthorizedWorkspaceShell(
            portal: 'builder',
            assignmentId: 'a',
            assignments: [
              {'id': 'a', 'role': 'subbuilder_admin', 'builderId': id}
            ]);
    expect(resolve(null), isNull);
    final shell = resolve('b') as BuilderShell;
    expect(shell.builderId, 'b');
    expect(shell.isSubBuilder, isTrue);
  });
}
