import 'package:flutter/material.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import '../resident_api.dart';
import '../resident_theme.dart';

/// Report an issue (title, category, description, optional location) and see the
/// resident's own reported issues. The backend files the issue against the
/// resident's own society, tower and flat and only ever returns their own issues.
class ResidentIssuesPage extends StatefulWidget {
  const ResidentIssuesPage({super.key, required this.api});
  final ResidentApi api;

  @override
  State<ResidentIssuesPage> createState() => _ResidentIssuesPageState();
}

class _ResidentIssuesPageState extends State<ResidentIssuesPage> {
  final _formKey = GlobalKey<FormState>();
  final _title = TextEditingController();
  final _description = TextEditingController();
  final _location = TextEditingController();
  String? _category;
  bool _sending = false;
  String? _sendError;
  List<ResidentIssue>? _issues;
  String? _loadError;

  @override
  void initState() {
    super.initState();
    _loadIssues();
  }

  @override
  void dispose() {
    _title.dispose();
    _description.dispose();
    _location.dispose();
    super.dispose();
  }

  Future<void> _loadIssues() async {
    try {
      final list = await widget.api.issues();
      if (!mounted) return;
      setState(() {
        _issues = list;
        _loadError = null;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loadError = 'Could not load your issues.');
    }
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() {
      _sending = true;
      _sendError = null;
    });
    try {
      await widget.api.reportIssue(
        title: _title.text,
        category: _category!,
        description: _description.text,
        location: _location.text,
      );
      if (!mounted) return;
      _formKey.currentState?.reset();
      _title.clear();
      _description.clear();
      _location.clear();
      setState(() => _category = null);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Issue reported. Your society team will follow up.')),
      );
      await _loadIssues();
    } on ApiException catch (e) {
      if (mounted) setState(() => _sendError = e.message);
    } catch (_) {
      if (mounted) setState(() => _sendError = 'Could not send your report. Try again.');
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width >= 1100;
    final form = _buildForm();
    final history = _buildHistory();
    return RefreshIndicator(
      onRefresh: _loadIssues,
      child: ListView(
        padding: const EdgeInsets.all(RSpace.side),
        children: [
          if (wide)
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: form),
                const SizedBox(width: 24),
                Expanded(child: history),
              ],
            )
          else ...[
            form,
            const SizedBox(height: 24),
            history,
          ],
        ],
      ),
    );
  }

  Widget _buildForm() {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(RSpace.cardRadius),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Form(
        key: _formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Report an issue', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: RColors.ink)),
            const SizedBox(height: 4),
            const Text('Your society team receives it with your flat details.', style: TextStyle(color: RColors.muted)),
            const SizedBox(height: 16),
            TextFormField(
              key: const ValueKey('issue-title'),
              controller: _title,
              maxLength: 120,
              decoration: const InputDecoration(labelText: 'Issue title *', border: OutlineInputBorder()),
              validator: (v) => (v ?? '').trim().isEmpty ? 'Enter a short title' : null,
            ),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              key: const ValueKey('issue-category'),
              initialValue: _category,
              decoration: const InputDecoration(labelText: 'Category *', border: OutlineInputBorder()),
              items: [for (final c in residentIssueCategories) DropdownMenuItem(value: c, child: Text(c))],
              onChanged: (v) => setState(() => _category = v),
              validator: (v) => v == null ? 'Choose a category' : null,
            ),
            const SizedBox(height: 16),
            TextFormField(
              key: const ValueKey('issue-description'),
              controller: _description,
              maxLines: 4,
              maxLength: 2000,
              decoration: const InputDecoration(
                labelText: 'Description *',
                alignLabelWithHint: true,
                border: OutlineInputBorder(),
              ),
              validator: (v) => (v ?? '').trim().length < 5 ? 'Describe the issue (at least 5 characters)' : null,
            ),
            const SizedBox(height: 8),
            TextFormField(
              key: const ValueKey('issue-location'),
              controller: _location,
              maxLength: 120,
              decoration: const InputDecoration(
                labelText: 'Where? (optional, e.g. kitchen, lobby)',
                border: OutlineInputBorder(),
              ),
            ),
            if (_sendError != null) ...[
              const SizedBox(height: 6),
              Text(_sendError!, style: const TextStyle(color: RColors.alert)),
            ],
            const SizedBox(height: 12),
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: RColors.teal, padding: const EdgeInsets.symmetric(vertical: 14)),
              onPressed: _sending ? null : _submit,
              icon: _sending
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : const Icon(Icons.send_outlined, size: 18),
              label: Text(_sending ? 'Sending…' : 'Submit issue'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildHistory() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text('My reported issues', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: RColors.ink)),
        const SizedBox(height: 10),
        if (_loadError != null)
          Row(children: [
            Expanded(child: Text(_loadError!, style: const TextStyle(color: RColors.alert))),
            TextButton(onPressed: _loadIssues, child: const Text('Try again')),
          ])
        else if (_issues == null)
          const LinearProgressIndicator()
        else if (_issues!.isEmpty)
          const Text('You have not reported any issues yet.', style: TextStyle(color: RColors.muted))
        else
          for (final i in _issues!) _IssueCard(issue: i),
      ],
    );
  }
}

class _IssueCard extends StatelessWidget {
  const _IssueCard({required this.issue});
  final ResidentIssue issue;

  @override
  Widget build(BuildContext context) {
    final label = residentIssueStatusLabel(issue.status);
    final color = switch (label) {
      'Open' => RColors.amber,
      'In progress' => RColors.waterDetail,
      'Resolved' => RColors.green,
      'Rejected' => RColors.alert,
      _ => RColors.muted,
    };
    final d = issue.createdAt;
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Text(issue.title, style: const TextStyle(fontWeight: FontWeight.w700, color: RColors.ink))),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12)),
                  child: Text(label, style: TextStyle(color: color, fontWeight: FontWeight.w700, fontSize: 12)),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              [issue.category, if (d != null) '${d.day}/${d.month}/${d.year}'].where((s) => s.isNotEmpty).join(' · '),
              style: const TextStyle(color: RColors.muted, fontSize: 12),
            ),
            if (issue.description.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(issue.description),
            ],
            if (issue.response != null) ...[
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: RColors.pageBg, borderRadius: BorderRadius.circular(10)),
                child: Text('Society response: ${issue.response}', style: const TextStyle(fontSize: 13)),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
