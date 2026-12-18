import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tag_taksi/main.dart';

void main() {
  testWidgets('starts in passenger mode and switches to driver mode', (tester) async {
    await tester.pumpWidget(const TagTaksiApp());

    expect(find.text('Yolcu modu'), findsOneWidget);
    expect(find.widgetWithText(TextButton, 'Taksi çağır'), findsOneWidget);

    await tester.tap(find.text('Sürücü'));
    await tester.pumpAndSettle();

    expect(find.text('Sürücü modu'), findsOneWidget);
    expect(find.text('Gelen yolculuklar'), findsOneWidget);
    expect(find.text('Çevrim dışı'), findsOneWidget);
  });
}
