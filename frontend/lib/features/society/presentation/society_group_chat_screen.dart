import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/core/platform/web_image_picker.dart';

class SocietyGroupChatScreen extends StatefulWidget {
  final String? societyId;

  const SocietyGroupChatScreen({super.key, this.societyId});

  @override
  State<SocietyGroupChatScreen> createState() => _SocietyGroupChatScreenState();
}

class _SocietyGroupChatScreenState extends State<SocietyGroupChatScreen> {
  List<Map<String, dynamic>> _channels = [];
  Map<String, dynamic>? _selectedChannel;
  List<Map<String, dynamic>> _messages = [];
  bool _loadingChannels = true;
  bool _sending = false;
  String? _pendingImageDataUrl;
  final TextEditingController _msgCtrl = TextEditingController();
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _loadChannels();
    _timer = Timer.periodic(const Duration(seconds: 4), (_) {
      if (mounted && _selectedChannel != null) {
        _loadMessages(silent: true);
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _msgCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadChannels() async {
    setState(() => _loadingChannels = true);
    try {
      final api = context.read<AuthProvider>().api;
      final q = widget.societyId != null ? '?societyId=${widget.societyId}' : '';
      final res = await api.get('/society-ops/chat/channels$q');
      final list = List<Map<String, dynamic>>.from(
        (res['channels'] as List? ?? []).map((e) => Map<String, dynamic>.from(e)),
      );
      if (!mounted) return;
      setState(() {
        _channels = list;
        _selectedChannel ??= list.isNotEmpty ? list.first : null;
        _loadingChannels = false;
      });
      if (_selectedChannel != null) {
        _loadMessages();
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => _loadingChannels = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _loadMessages({bool silent = false}) async {
    final ch = _selectedChannel;
    if (ch == null) return;
    try {
      final api = context.read<AuthProvider>().api;
      final params = <String>[];
      if (widget.societyId != null) params.add('societyId=${widget.societyId}');
      if (ch['towerId'] != null) params.add('towerId=${ch['towerId']}');
      final qs = params.isNotEmpty ? '?${params.join('&')}' : '';
      final list = List<dynamic>.from(await api.get('/society-ops/chat/messages$qs'));
      if (!mounted) return;
      setState(() {
        _messages = list.map((e) => Map<String, dynamic>.from(e)).toList();
      });
    } catch (_) {}
  }

  Future<void> _pickImage() async {
    final dataUrl = await pickImageAsDataUrl();
    if (dataUrl != null && mounted) {
      setState(() => _pendingImageDataUrl = dataUrl);
    }
  }

  Future<void> _send() async {
    final ch = _selectedChannel;
    if (ch == null) return;
    final text = _msgCtrl.text.trim();
    if (text.isEmpty && _pendingImageDataUrl == null) return;

    setState(() => _sending = true);
    try {
      final api = context.read<AuthProvider>().api;
      await api.post('/society-ops/chat/messages', {
        if (widget.societyId != null) 'societyId': widget.societyId,
        if (ch['towerId'] != null) 'towerId': ch['towerId'],
        if (text.isNotEmpty) 'text': text,
        if (_pendingImageDataUrl != null) 'imageDataUrl': _pendingImageDataUrl,
      });
      _msgCtrl.clear();
      setState(() => _pendingImageDataUrl = null);
      await _loadMessages(silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Widget _buildImagePreview(String dataUrl) {
    try {
      final commaIdx = dataUrl.indexOf(',');
      final b64 = commaIdx >= 0 ? dataUrl.substring(commaIdx + 1) : dataUrl;
      final bytes = base64Decode(b64);
      return ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: Image.memory(
          bytes,
          width: 220,
          height: 160,
          fit: BoxFit.cover,
        ),
      );
    } catch (_) {
      return const SizedBox.shrink();
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final myUserId = auth.user?['id']?.toString();

    if (_loadingChannels) {
      return const Center(child: CircularProgressIndicator());
    }

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 8),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Society & Tower Group Chat',
                        style: Theme.of(context)
                            .textTheme
                            .headlineSmall
                            ?.copyWith(fontWeight: FontWeight.bold)),
                    Text(
                      'Main society group and every tower group (text & images)',
                      style:
                          TextStyle(fontSize: 12, color: Colors.grey.shade600),
                    ),
                  ],
                ),
              ),
              IconButton(
                onPressed: _loadChannels,
                icon: const Icon(Icons.refresh),
              ),
            ],
          ),
        ),
        // Channel chips (Main Society Group + Tower Groups)
        SizedBox(
          height: 44,
          child: ListView.builder(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            itemCount: _channels.length,
            itemBuilder: (ctx, i) {
              final ch = _channels[i];
              final selected = ch['id'] == _selectedChannel?['id'];
              return Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  avatar: Icon(
                    ch['channelType'] == 'society'
                        ? Icons.groups
                        : Icons.apartment,
                    size: 16,
                  ),
                  label: Text(ch['name'] ?? ''),
                  selected: selected,
                  onSelected: (_) {
                    setState(() => _selectedChannel = ch);
                    _loadMessages();
                  },
                ),
              );
            },
          ),
        ),
        const Divider(height: 12),

        // Messages list
        Expanded(
          child: _messages.isEmpty
              ? const Center(
                  child: Text('No messages in this group yet. Say hello!'))
              : ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: _messages.length,
                  itemBuilder: (ctx, i) {
                    final m = _messages[i];
                    final isMe = m['senderUserId']?.toString() == myUserId;
                    return Align(
                      alignment:
                          isMe ? Alignment.centerRight : Alignment.centerLeft,
                      child: Container(
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.all(12),
                        constraints: const BoxConstraints(maxWidth: 420),
                        decoration: BoxDecoration(
                          color: isMe
                              ? const Color(0xFF0D9488).withValues(alpha: 0.14)
                              : Theme.of(context).cardColor,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                              color: Theme.of(context).dividerColor),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${m['senderName'] ?? ''} • ${(m['senderRole'] ?? '').toString().replaceAll('_', ' ').toUpperCase()}',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.bold,
                                color: Colors.grey.shade600,
                              ),
                            ),
                            if (m['imageDataUrl'] != null) ...[
                              const SizedBox(height: 6),
                              _buildImagePreview(m['imageDataUrl'].toString()),
                            ],
                            if (m['text'] != null &&
                                m['text'].toString().isNotEmpty) ...[
                              const SizedBox(height: 6),
                              Text(m['text'].toString()),
                            ],
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),

        // Pending image preview
        if (_pendingImageDataUrl != null)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
            child: Row(
              children: [
                _buildImagePreview(_pendingImageDataUrl!),
                IconButton(
                  onPressed: () => setState(() => _pendingImageDataUrl = null),
                  icon: const Icon(Icons.close, color: Colors.red),
                ),
              ],
            ),
          ),

        // Input bar
        Container(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surface,
            border: Border(top: BorderSide(color: Theme.of(context).dividerColor)),
          ),
          child: Row(
            children: [
              IconButton(
                tooltip: 'Attach Image',
                onPressed: _pickImage,
                icon: const Icon(Icons.image_outlined),
              ),
              Expanded(
                child: TextField(
                  controller: _msgCtrl,
                  onSubmitted: (_) => _send(),
                  decoration: InputDecoration(
                    hintText:
                        'Message ${_selectedChannel?['name'] ?? 'group'}...',
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton.icon(
                onPressed: _sending ? null : _send,
                icon: const Icon(Icons.send, size: 16),
                label: const Text('Send'),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
