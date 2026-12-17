// ignore_for_file: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tag_taksi/main.dart';

void main() {
  testWidgets('starts in Turkish passenger mode and switches to driver mode', (tester) async {
    await tester.pumpWidget(const TagTaksiApp());

    expect(find.text('Yolcu modu'), findsOneWidget);
    expect(find.text('Taksi çağır'), findsNWidgets(2));

    await tester.tap(find.text('Sürücü'));
    await tester.pumpAndSettle();

    expect(find.text('Sürücü modu'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Gelen yolculuklar'), 250);
    await tester.pumpAndSettle();
    expect(find.text('Gelen yolculuklar'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Çevrim dışı'), 250);
    await tester.pumpAndSettle();
    expect(find.text('Çevrim dışı'), findsOneWidget);
  });

  testWidgets('switches application language to English', (tester) async {
    await tester.pumpWidget(const TagTaksiApp());

    await tester.tap(find.byTooltip('Dil'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('English'));
    await tester.pumpAndSettle();

    expect(find.text('Passenger mode'), findsOneWidget);
    expect(find.text('Request a taxi'), findsNWidgets(2));
  });

  testWidgets('Arabic locale uses right-to-left layout direction', (tester) async {
    await tester.pumpWidget(const TagTaksiApp());

    await tester.tap(find.byTooltip('Dil'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('العربية'));
    await tester.pumpAndSettle();

    expect(find.text('وضع الراكب'), findsOneWidget);
    expect(
      Directionality.of(tester.element(find.text('وضع الراكب'))),
      TextDirection.rtl,
    );
  });
}
