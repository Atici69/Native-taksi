import 'package:flutter_test/flutter_test.dart';
import 'package:tag_taksi/main.dart';

void main() {
  testWidgets('starts in passenger mode and switches to driver mode', (tester) async {
    await tester.pumpWidget(const TagTaksiApp());

    expect(find.text('Yolcu modu'), findsOneWidget);
    expect(find.text('Taksi çağır').at(1), findsOneWidget);

    await tester.tap(find.text('Sürücü'));
    await tester.pumpAndSettle();

    expect(find.text('Sürücü modu'), findsOneWidget);
    expect(find.text('Çevrim dışı'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Gelen yolculuklar'), 200);
    expect(find.text('Gelen yolculuklar'), findsOneWidget);
  });
}
