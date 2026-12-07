import 'package:flutter/material.dart';

/// Opens a form as a full-screen dedicated page on mobile (< 640px)
/// and as a clean modal Dialog on desktop (>= 640px).
Future<T?> showResponsiveForm<T>({
  required BuildContext context,
  required String title,
  required Widget Function(
    BuildContext ctx,
    StateSetter setFormState,
    bool isMobile,
  ) builder,
  required Future<void> Function(BuildContext ctx) onSubmit,
  String submitLabel = 'Save',
  double maxWidth = 520,
}) {
  final isMobile = MediaQuery.of(context).size.width < 640;

  if (isMobile) {
    return Navigator.of(context).push<T>(
      MaterialPageRoute<T>(
        fullscreenDialog: true,
        builder: (ctx) => _ResponsiveFormScaffold(
          title: title,
          submitLabel: submitLabel,
          isMobile: true,
          builder: builder,
          onSubmit: onSubmit,
        ),
      ),
    );
  }

  return showDialog<T>(
    context: context,
    builder: (ctx) => Dialog(
      insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: _ResponsiveFormDialogBody(
          title: title,
          submitLabel: submitLabel,
          builder: builder,
          onSubmit: onSubmit,
        ),
      ),
    ),
  );
}

class _ResponsiveFormScaffold extends StatefulWidget {
  final String title;
  final String submitLabel;
  final bool isMobile;
  final Widget Function(BuildContext, StateSetter, bool) builder;
  final Future<void> Function(BuildContext) onSubmit;

  const _ResponsiveFormScaffold({
    required this.title,
    required this.submitLabel,
    required this.isMobile,
    required this.builder,
    required this.onSubmit,
  });

  @override
  State<_ResponsiveFormScaffold> createState() =>
      _ResponsiveFormScaffoldState();
}

class _ResponsiveFormScaffoldState extends State<_ResponsiveFormScaffold> {
  bool _saving = false;

  Future<void> _handleSubmit() async {
    setState(() => _saving = true);
    try {
      await widget.onSubmit(context);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(
          widget.title,
          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            widget.builder(context, setState, true),
            const SizedBox(height: 20),
            FilledButton(
              style: FilledButton.styleFrom(
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
              onPressed: _saving ? null : _handleSubmit,
              child: Text(_saving ? 'Saving...' : widget.submitLabel),
            ),
            const SizedBox(height: 10),
            OutlinedButton(
              style: OutlinedButton.styleFrom(
                padding: const EdgeInsets.symmetric(vertical: 13),
              ),
              onPressed: () => Navigator.pop(context),
              child: const Text('Cancel'),
            ),
          ],
        ),
      ),
    );
  }
}

class _ResponsiveFormDialogBody extends StatefulWidget {
  final String title;
  final String submitLabel;
  final Widget Function(BuildContext, StateSetter, bool) builder;
  final Future<void> Function(BuildContext) onSubmit;

  const _ResponsiveFormDialogBody({
    required this.title,
    required this.submitLabel,
    required this.builder,
    required this.onSubmit,
  });

  @override
  State<_ResponsiveFormDialogBody> createState() =>
      _ResponsiveFormDialogBodyState();
}

class _ResponsiveFormDialogBodyState extends State<_ResponsiveFormDialogBody> {
  bool _saving = false;

  Future<void> _handleSubmit() async {
    setState(() => _saving = true);
    try {
      await widget.onSubmit(context);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  widget.title,
                  style: Theme.of(context)
                      .textTheme
                      .titleLarge
                      ?.copyWith(fontWeight: FontWeight.bold),
                ),
              ),
              IconButton(
                onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.close),
              ),
            ],
          ),
          const SizedBox(height: 12),
          widget.builder(context, setState, false),
          const SizedBox(height: 20),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              OutlinedButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Cancel'),
              ),
              const SizedBox(width: 10),
              FilledButton(
                onPressed: _saving ? null : _handleSubmit,
                child: Text(_saving ? 'Saving...' : widget.submitLabel),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
