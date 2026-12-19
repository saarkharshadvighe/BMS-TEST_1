abstract class RealtimeSocketChannel {
  void sendText(String text);
  void close();
}

Future<RealtimeSocketChannel> connectRealtimeSocket(
  String url, {
  required void Function() onOpen,
  required void Function(String message) onMessage,
  required void Function(int? code, String? reason) onClose,
  required void Function(Object error) onError,
}) {
  throw UnsupportedError('WebSocket is not supported on this platform.');
}
