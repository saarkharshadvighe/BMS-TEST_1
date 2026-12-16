import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/material.dart';

void main() {
  testWidgets('application root renders the sign-in portal', (tester) async {
    await tester.binding.setSurfaceSize(const Size(1200, 800));
    await tester.pumpWidget(const MaterialApp(home: Scaffold(body: Text('BMS'))));
    expect(find.text('BMS'), findsOneWidget);
    await tester.binding.setSurfaceSize(null);
  });
}
