import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'package:flutter/foundation.dart';
import 'package:saark_bms_frontend/core/config/environment_config.dart';
import 'realtime_socket.dart';

class DeviceRealtimeState {
  final String deviceId;
  int sessionEpoch;
  int configGeneration;
  int streamSeq;
  int stateRevision;
  int metadataRevision;
  int persistedRevision;
  String availability;
  String connectionStatus;
  String? lastSuccessAt;
  bool isStale;
  List<int> registerValues;
  List<int> registerObservedAtMs;
  Map<int, int> desiredRegisters;
  String persistenceStatus;
  String? persistenceError;

  DeviceRealtimeState({
    required this.deviceId,
    required this.sessionEpoch,
    required this.configGeneration,
    this.streamSeq = 0,
    required this.stateRevision,
    this.metadataRevision = 1,
    required this.persistedRevision,
    required this.availability,
    required this.connectionStatus,
    required this.lastSuccessAt,
    required this.isStale,
    required this.registerValues,
    List<int>? registerObservedAtMs,
    Map<int, int>? desiredRegisters,
    this.persistenceStatus = 'clean',
    this.persistenceError,
  })  : registerObservedAtMs = registerObservedAtMs ?? [],
        desiredRegisters = desiredRegisters ?? {};
}

class RealtimeService extends ChangeNotifier {
  static final RealtimeService instance = RealtimeService._();
  RealtimeService._();

  RealtimeSocketChannel? _channel;
  String? _token;
  bool _authenticated = false;
  bool _connecting = false;
  bool _manualDisconnect = false;
  int _reconnectAttempt = 0;
  int _connectionGen = 0;
  Timer? _reconnectTimer;
  Timer? _pingTimer;
  final _random = Random();

  final Map<String, int> _deviceRefCounts = {};
  final Map<String, int> _scopeRefCounts = {};
  final Map<String, DeviceRealtimeState> _states = {};
  final StreamController<String> _deviceUpdateController =
      StreamController<String>.broadcast();
  final StreamController<Map<String, dynamic>> _commandStatusController =
      StreamController<Map<String, dynamic>>.broadcast();

  bool get isConnected => _channel != null && _authenticated;
  Stream<String> get onDeviceUpdate => _deviceUpdateController.stream;
  Stream<Map<String, dynamic>> get onCommandStatus => _commandStatusController.stream;

  @visibleForTesting
  static String? testWsUrlOverride;

  @visibleForTesting
  static Future<RealtimeSocketChannel> Function(
    String url, {
    required void Function() onOpen,
    required void Function(String message) onMessage,
    required void Function(int? code, String? reason) onClose,
    required void Function(Object error) onError,
  })? testConnectorOverride;

  DeviceRealtimeState? getDeviceState(String deviceId) => _states[deviceId];

  static String buildWebSocketUrl() {
    if (testWsUrlOverride != null) return testWsUrlOverride!;
    final base = Uri.parse(EnvironmentConfig.selectedBaseUrl);
    final scheme = base.scheme == 'https' ? 'wss' : 'ws';
    final pathPrefix = base.path.endsWith('/')
        ? base.path.substring(0, base.path.length - 1)
        : base.path;
    return Uri(
      scheme: scheme,
      host: base.host,
      port: base.hasPort ? base.port : null,
      path: '$pathPrefix/realtime',
    ).toString();
  }

  void ensureConnected(String? token) {
    if (token == null || token.isEmpty) return;
    if (_token == token && (_channel != null || _connecting)) return;
    if (_token != token) {
      _closeSocketOnly();
      _token = token;
    }
    _manualDisconnect = false;
    _connect();
  }

  Future<void> _connect() async {
    if (_connecting || _channel != null || _token == null || _manualDisconnect) {
      return;
    }
    _connecting = true;
    final gen = ++_connectionGen;
    try {
      final url = buildWebSocketUrl();
      final connector = testConnectorOverride ?? connectRealtimeSocket;
      final channel = await connector(
        url,
        onOpen: () {
          if (gen != _connectionGen || _manualDisconnect) return;
          _connecting = false;
          _authenticated = false;
          if (_token != null) {
            _sendJson({'type': 'auth', 'token': _token});
          }
        },
        onMessage: (raw) {
          if (gen != _connectionGen || _manualDisconnect) return;
          _handleMessage(raw);
        },
        onClose: (code, _) {
          if (gen != _connectionGen) return;
          _connecting = false;
          _authenticated = false;
          _pingTimer?.cancel();
          _pingTimer = null;
          _channel = null;
          notifyListeners();
          // 4001 = auth rejected / expired / revoked -> do not spin reconnect
          if (!_manualDisconnect && code != 4001) {
            _scheduleReconnect();
          }
        },
        onError: (_) {
          if (gen != _connectionGen) return;
          _connecting = false;
          _authenticated = false;
          _channel = null;
          if (!_manualDisconnect) {
            _scheduleReconnect();
          }
        },
      );
      if (gen != _connectionGen || _manualDisconnect) {
        channel.close();
        return;
      }
      _channel = channel;
    } catch (_) {
      if (gen != _connectionGen) return;
      _connecting = false;
      _channel = null;
      if (!_manualDisconnect) {
        _scheduleReconnect();
      }
    }
  }

  void _scheduleReconnect() {
    if (_reconnectTimer != null || _manualDisconnect || _token == null) return;
    final expMs = min(30000, 1000 * pow(2, min(_reconnectAttempt, 5)).toInt());
    final jitter = _random.nextInt(500);
    _reconnectAttempt++;
    _reconnectTimer = Timer(Duration(milliseconds: expMs + jitter), () {
      _reconnectTimer = null;
      _connect();
    });
  }

  void _sendJson(Map<String, dynamic> msg) {
    _channel?.sendText(jsonEncode(msg));
  }

  Map<int, int> _parseIntMap(dynamic raw) {
    final out = <int, int>{};
    if (raw is Map) {
      raw.forEach((k, v) {
        final addr = int.tryParse(k.toString());
        if (addr != null && addr >= 0 && v is num) {
          out[addr] = v.toInt();
        }
      });
    }
    return out;
  }

  void _handleMessage(String raw) {
    try {
      final msg = jsonDecode(raw) as Map<String, dynamic>;
      final type = msg['type']?.toString();
      if (type == 'auth:ack') {
        _authenticated = true;
        _reconnectAttempt = 0;
        _pingTimer?.cancel();
        _pingTimer = Timer.periodic(const Duration(seconds: 25), (_) {
          _sendJson({'type': 'ping'});
        });
        for (final deviceId in _deviceRefCounts.keys) {
          _sendJson({'type': 'device:subscribe', 'deviceId': deviceId});
        }
        for (final towerId in _scopeRefCounts.keys) {
          _sendJson({'type': 'scope:subscribe', 'towerId': towerId});
        }
        notifyListeners();
        return;
      }

      if (type == 'subscription:error') {
        final deviceId = msg['deviceId']?.toString();
        final err = (msg['error']?.toString() ?? '').toLowerCase();
        if (deviceId != null &&
            (err.contains('revoked') ||
                err.contains('denied') ||
                err.contains('removed'))) {
          _states.remove(deviceId);
          _deviceRefCounts.remove(deviceId);
          _deviceUpdateController.add(deviceId);
          notifyListeners();
        }
        return;
      }

      if (type == 'device:snapshot') {
        final deviceId = msg['deviceId']?.toString();
        if (deviceId == null) return;
        final nextEpoch = (msg['sessionEpoch'] as num?)?.toInt() ?? 0;
        final nextGen = (msg['configGeneration'] as num?)?.toInt() ?? 0;
        final nextRev = (msg['stateRevision'] as num?)?.toInt() ?? 0;
        final nextMetaRev = (msg['metadataRevision'] as num?)?.toInt() ?? 1;
        final nextSeq = (msg['streamSeq'] as num?)?.toInt() ?? 0;
        final current = _states[deviceId];

        // Do not overwrite newer state with an older snapshot from the same epoch+generation
        if (current != null &&
            current.sessionEpoch == nextEpoch &&
            current.configGeneration == nextGen) {
          if (nextRev < current.stateRevision) return;
          if (nextRev == current.stateRevision &&
              nextMetaRev < current.metadataRevision) {
            return;
          }
        }

        final regsRaw = (msg['registerValues'] as List<dynamic>?) ?? const [];
        final regs = regsRaw.map((e) => (e as num?)?.toInt() ?? 0).toList();
        final obsRaw = (msg['registerObservedAtMs'] as List<dynamic>?) ?? const [];
        final obsMs = obsRaw.map((e) => (e as num?)?.toInt() ?? 0).toList();
        final avail = msg['availability']?.toString() ?? 'unknown';
        _states[deviceId] = DeviceRealtimeState(
          deviceId: deviceId,
          sessionEpoch: nextEpoch,
          configGeneration: nextGen,
          streamSeq: nextSeq,
          stateRevision: nextRev,
          metadataRevision: nextMetaRev,
          persistedRevision: (msg['persistedRevision'] as num?)?.toInt() ?? 0,
          availability: avail,
          connectionStatus:
              msg['connectionStatus']?.toString() ?? 'Not Connected',
          lastSuccessAt: msg['lastSuccessAt']?.toString(),
          isStale: msg['isStale'] == true ||
              avail == 'offline' ||
              avail == 'stale',
          registerValues: regs,
          registerObservedAtMs: obsMs,
          desiredRegisters: _parseIntMap(msg['desiredRegisters']),
          persistenceStatus: msg['persistencePending'] == true
              ? 'pending'
              : (msg['persistenceError'] != null ? 'error' : 'clean'),
          persistenceError: msg['persistenceError']?.toString(),
        );
        _deviceUpdateController.add(deviceId);
        notifyListeners();
        return;
      }

      if (type == 'command:status') {
        _commandStatusController.add(msg);
        notifyListeners();
        return;
      }

      if (type == 'device:delta') {
        final deviceId = msg['deviceId']?.toString();
        if (deviceId == null) return;
        final current = _states[deviceId];
        final nextEpoch = (msg['sessionEpoch'] as num?)?.toInt() ?? 0;
        final nextGen = (msg['configGeneration'] as num?)?.toInt() ?? 0;
        final nextSeq = (msg['streamSeq'] as num?)?.toInt() ?? 0;
        final baseRev = (msg['baseRevision'] as num?)?.toInt() ?? 0;
        final nextRev = (msg['stateRevision'] as num?)?.toInt() ?? 0;
        final nextMetaRev =
            (msg['metadataRevision'] as num?)?.toInt() ?? current?.metadataRevision ?? 1;

        if (current == null ||
            current.sessionEpoch != nextEpoch ||
            current.configGeneration != nextGen ||
            baseRev > current.stateRevision ||
            (nextSeq > 0 && current.streamSeq > 0 && nextSeq > current.streamSeq + 1)) {
          _sendJson({'type': 'device:resync', 'deviceId': deviceId});
          return;
        }

        // Duplicate / out-of-order rejection
        if (nextSeq > 0 && current.streamSeq > 0 && nextSeq <= current.streamSeq) {
          return;
        }
        final isMetadataUpdate = msg['metadataOnly'] == true ||
            nextMetaRev > current.metadataRevision ||
            (nextSeq > current.streamSeq && nextSeq > 0) ||
            (msg['observationAt'] != null &&
                msg['observationAt']?.toString() != current.lastSuccessAt) ||
            (msg['availability'] != null &&
                msg['availability']?.toString() != current.availability) ||
            (msg['persistenceStatus'] != null &&
                msg['persistenceStatus']?.toString() != current.persistenceStatus);

        if (nextRev <= current.stateRevision && !isMetadataUpdate) return;

        final changed = msg['changedRegisters'] as Map<String, dynamic>? ?? {};
        changed.forEach((k, v) {
          final addr = int.tryParse(k);
          if (addr != null && addr >= 0) {
            while (current.registerValues.length <= addr) {
              current.registerValues.add(0);
            }
            current.registerValues[addr] = (v as num?)?.toInt() ?? 0;
          }
        });
        if (msg.containsKey('desiredRegisters')) {
          current.desiredRegisters = _parseIntMap(msg['desiredRegisters']);
        }
        current.streamSeq = nextSeq > 0 ? nextSeq : current.streamSeq;
        current.stateRevision = max(current.stateRevision, nextRev);
        current.metadataRevision = max(current.metadataRevision, nextMetaRev);
        current.persistedRevision =
            (msg['persistedRevision'] as num?)?.toInt() ??
                current.persistedRevision;
        current.availability =
            msg['availability']?.toString() ?? current.availability;
        current.connectionStatus =
            msg['connectionStatus']?.toString() ??
                (current.availability == 'online'
                    ? 'Connected'
                    : 'Not Connected');
        current.lastSuccessAt =
            msg['observationAt']?.toString() ?? current.lastSuccessAt;
        final obsIso = msg['observationAt']?.toString();
        final obsEpochMs = obsIso != null ? DateTime.tryParse(obsIso)?.millisecondsSinceEpoch : null;
        final obsAddrs = (msg['observedAddresses'] as List<dynamic>?) ?? const [];
        if (obsEpochMs != null && obsAddrs.isNotEmpty) {
          for (final aRaw in obsAddrs) {
            final a = (aRaw as num?)?.toInt();
            if (a != null && a >= 0) {
              while (current.registerObservedAtMs.length <= a) {
                current.registerObservedAtMs.add(0);
              }
              current.registerObservedAtMs[a] = obsEpochMs;
            }
          }
        }
        current.persistenceStatus =
            msg['persistenceStatus']?.toString() ?? current.persistenceStatus;
        current.persistenceError = msg['persistenceError']?.toString();
        current.isStale = msg.containsKey('isStale')
            ? msg['isStale'] == true
            : (current.availability == 'offline' ||
                current.availability == 'stale');
        _deviceUpdateController.add(deviceId);
        notifyListeners();
        return;
      }

      if (type == 'device:resync_required') {
        final deviceId = msg['deviceId']?.toString();
        if (deviceId != null) {
          _sendJson({'type': 'device:resync', 'deviceId': deviceId});
        }
      }
    } catch (_) {}
  }

  void subscribeDevice(String deviceId, {String? token}) {
    if (token != null && token.isNotEmpty) {
      ensureConnected(token);
    }
    final count = (_deviceRefCounts[deviceId] ?? 0) + 1;
    _deviceRefCounts[deviceId] = count;
    if (count == 1 && isConnected) {
      _sendJson({'type': 'device:subscribe', 'deviceId': deviceId});
    }
  }

  void unsubscribeDevice(String deviceId) {
    final count = _deviceRefCounts[deviceId] ?? 0;
    if (count <= 1) {
      _deviceRefCounts.remove(deviceId);
      if (isConnected) {
        _sendJson({'type': 'device:unsubscribe', 'deviceId': deviceId});
      }
    } else {
      _deviceRefCounts[deviceId] = count - 1;
    }
  }

  void subscribeScope(String towerId, {String? token}) {
    if (token != null && token.isNotEmpty) {
      ensureConnected(token);
    }
    final count = (_scopeRefCounts[towerId] ?? 0) + 1;
    _scopeRefCounts[towerId] = count;
    if (count == 1 && isConnected) {
      _sendJson({'type': 'scope:subscribe', 'towerId': towerId});
    }
  }

  void unsubscribeScope(String towerId) {
    final count = _scopeRefCounts[towerId] ?? 0;
    if (count <= 1) {
      _scopeRefCounts.remove(towerId);
      if (isConnected) {
        _sendJson({'type': 'scope:unsubscribe', 'towerId': towerId});
      }
    } else {
      _scopeRefCounts[towerId] = count - 1;
    }
  }

  void _closeSocketOnly() {
    _connectionGen++;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _pingTimer?.cancel();
    _pingTimer = null;
    _authenticated = false;
    _connecting = false;
    _channel?.close();
    _channel = null;
  }

  void disconnect() {
    _manualDisconnect = true;
    _token = null;
    _deviceRefCounts.clear();
    _scopeRefCounts.clear();
    _states.clear();
    _closeSocketOnly();
    notifyListeners();
  }
}
