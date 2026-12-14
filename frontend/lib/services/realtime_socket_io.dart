import 'dart:async';
import 'dart:io' as io;
import 'realtime_socket_stub.dart';
export 'realtime_socket_stub.dart' show RealtimeSocketChannel;

class _IoRealtimeSocketChannel implements RealtimeSocketChannel {
  final io.WebSocket _ws;
  StreamSubscription<dynamic>? _sub;

  _IoRealtimeSocketChannel(this._ws);

  @override
  void sendText(String text) {
    if (_ws.readyState == io.WebSocket.open) {
      _ws.add(text);
    }
  }

  @override
  void close() {
    _sub?.cancel();
    _sub = null;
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
  final ws = await io.WebSocket.connect(url);
  final channel = _IoRealtimeSocketChannel(ws);
  Timer.run(onOpen);
  channel._sub = ws.listen(
    (data) {
      if (data is String) onMessage(data);
    },
    onDone: () => onClose(ws.closeCode, ws.closeReason),
    onError: (err) => onError(err),
    cancelOnError: true,
  );
  return channel;
}
