import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class NoticesScreen extends StatefulWidget {
  final String? societyId;
  final bool createOnOpen;
  const NoticesScreen({super.key, this.createOnOpen = false, this.societyId});
  @override State<NoticesScreen> createState() => _NoticesScreenState();
}

class _NoticesScreenState extends State<NoticesScreen> {
  List<dynamic> _items = [];
  bool _loading = true;
  @override
  void initState() {
    super.initState();
    _load().then((_) {
      if (mounted && widget.createOnOpen) _create();
    });
  }
  Future<void> _load() async { try { final d = await context.read<AuthProvider>().api.get('/notices?societyId=${widget.societyId}'); if (mounted) setState(() => _items = List<dynamic>.from(d)); } finally { if (mounted) setState(() => _loading = false); } }
  Future<void> _create() async {
    final title = TextEditingController(), body = TextEditingController(), society = TextEditingController(text: widget.societyId);
    await showDialog(context: context, builder: (ctx) => AlertDialog(title: const Text('Publish Society Notice'), content: Column(mainAxisSize: MainAxisSize.min, children: [TextField(readOnly: widget.societyId != null, controller: society, decoration: const InputDecoration(labelText: 'Society ID *')), TextField(controller: title, decoration: const InputDecoration(labelText: 'Title *')), TextField(controller: body, maxLines: 4, decoration: const InputDecoration(labelText: 'Notice *'))]), actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')), FilledButton(onPressed: () async { try { await context.read<AuthProvider>().api.post('/notices', {'societyId': society.text.trim(), 'title': title.text.trim(), 'body': body.text.trim(), 'status': 'Published'}); if (ctx.mounted) Navigator.pop(ctx); _load(); } catch (e) { if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString()))); } }, child: const Text('Publish'))]));
  }
  @override Widget build(BuildContext context) => Column(children: [Padding(padding: const EdgeInsets.all(16), child: Row(children: [Expanded(child: Text('Society Notices', style: Theme.of(context).textTheme.titleLarge)), IconButton(onPressed: _load, icon: const Icon(Icons.refresh)), FilledButton.icon(onPressed: widget.societyId == null ? null : _create, icon: const Icon(Icons.add), label: const Text('Publish'))])), Expanded(child: _loading ? const Center(child: CircularProgressIndicator()) : _items.isEmpty ? const Center(child: Text('No published notices.')) : ListView.builder(itemCount: _items.length, itemBuilder: (_, i) { final n = Map<String, dynamic>.from(_items[i]); return Card(child: ListTile(leading: const Icon(Icons.campaign_outlined), title: Text(n['title']?.toString() ?? '-'), subtitle: Text('${n['body'] ?? ''}\n${n['publishedAt'] ?? ''}'))); }))]);
}
