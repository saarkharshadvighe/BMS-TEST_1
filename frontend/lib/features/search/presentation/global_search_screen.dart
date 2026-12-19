import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class GlobalSearchScreen extends StatefulWidget {
  final String initialQuery;
  final ValueChanged<Map<String, dynamic>>? onSelect;
  const GlobalSearchScreen({super.key, this.initialQuery = '', this.onSelect});
  @override State<GlobalSearchScreen> createState() => _GlobalSearchScreenState();
}

class _GlobalSearchScreenState extends State<GlobalSearchScreen> {
  final _controller = TextEditingController();
  List<dynamic> _results = [];
  bool _loading = false;
  String? _error;
  @override void initState() { super.initState(); if (widget.initialQuery.trim().isNotEmpty) { _controller.text = widget.initialQuery; WidgetsBinding.instance.addPostFrameCallback((_) => _search(widget.initialQuery)); } }
  Future<void> _search(String value) async {
    if (value.trim().length < 2) { setState(() => _results = []); return; }
    setState(() => _loading = true);
    try { final data = await context.read<AuthProvider>().api.get('/hierarchy/search?q=${Uri.encodeQueryComponent(value.trim())}'); if (mounted) setState(() { _results = List<dynamic>.from(data); _error = null; }); }
    catch (e) { if (mounted) setState(() { _results = []; _error = e.toString(); }); }
    finally { if (mounted) setState(() => _loading = false); }
  }
  @override void dispose() { _controller.dispose(); super.dispose(); }
  @override Widget build(BuildContext context) => Column(children: [
    Padding(padding: const EdgeInsets.all(16), child: TextField(controller: _controller, onChanged: _search, decoration: const InputDecoration(prefixIcon: Icon(Icons.search), labelText: 'Search authorised hierarchy'))),
    Expanded(child: _loading ? const Center(child: CircularProgressIndicator()) : _error != null ? Center(child: Text(_error!, style: const TextStyle(color: Colors.red))) : _results.isEmpty ? const Center(child: Text('No authorized entities found.')) : ListView.builder(itemCount: _results.length, itemBuilder: (_, i) { final r = Map<String, dynamic>.from(_results[i]); return ListTile(onTap: widget.onSelect == null ? null : () => widget.onSelect!(r), leading: const Icon(Icons.account_tree_outlined), title: Text(r['name']?.toString() ?? '-'), subtitle: Text('${r['type']} • ${r['parentName'] ?? '-'}'), trailing: widget.onSelect == null ? null : const Icon(Icons.open_in_new, size: 16)); }))
  ]);
}
