// ignore_for_file: avoid_web_libraries_in_flutter, deprecated_member_use
import 'dart:async';
import 'dart:html' as html;
import 'realtime_socket_stub.dart';
export 'realtime_socket_stub.dart' show RealtimeSocketChannel;

class _WebRealtimeSocketChannel implements RealtimeSocketChannel {
  final html.WebSocket _ws;
  final List<StreamSubscription<dynamic>> _subs = [];

  _WebRealtimeSocketChannel(this._ws);

  @override
  void sendText(String text) {
    if (_ws.readyState == html.WebSocket.OPEN) {
      _ws.sendString(text);
    }
  }

  @override
  void close() {
    for (final s in _subs) {
      s.cancel();
    }
    _subs.clear();
    try {
      _ws.close(1000, 'Client closed');
    } catch (_) {}
  }
}

Future<RealtimeSocketChannel> connectRealtimeSocket(
  String url, {
  required void Function() onOpen,
  required void Function(String message) onMessage,
  required void Function(int? code, String? reason) onClose,
  required void Function(Object error) onError,
}) async {
  final ws = html.WebSocket(url);
  final channel = _WebRealtimeSocketChannel(ws);
  channel._subs.add(ws.onOpen.listen((_) => onOpen()));
  channel._subs.add(ws.onMessage.listen((ev) {
    final data = ev.data;
    if (data is String) {
      onMessage(data);
    }
  }));
  channel._subs.add(ws.onClose.listen((ev) => onClose(ev.code, ev.reason)));
  channel._subs.add(ws.onError.listen((ev) => onError(ev)));
  return channel;
}
