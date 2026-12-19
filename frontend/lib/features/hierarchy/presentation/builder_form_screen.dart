import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';

class BuilderFormScreen extends StatefulWidget {
  final Map<String, dynamic>? existing;
  final List<dynamic> organisations;
  final List<dynamic> leadBuilders;
  final String? lockedOrganisationId;
  final String? lockedOrganisationName;
  final String? lockedParentBuilderId;
  final String? lockedParentBuilderName;
  final bool requireParentBuilder;

  const BuilderFormScreen({
    super.key,
    this.existing,
    this.organisations = const [],
    this.leadBuilders = const [],
    this.lockedOrganisationId,
    this.lockedOrganisationName,
    this.lockedParentBuilderId,
    this.lockedParentBuilderName,
    this.requireParentBuilder = false,
  });

  @override
  State<BuilderFormScreen> createState() => _BuilderFormScreenState();
}

class _BuilderFormScreenState extends State<BuilderFormScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _name;
  late final TextEditingController _code;
  late final TextEditingController _city;
  late final TextEditingController _state;
  late final TextEditingController _contact;

  String? _organisationId;
  String? _parentBuilderId;
  bool _submitting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final e = widget.existing;
    _name = TextEditingController(text: e?['name']?.toString() ?? '');
    _code = TextEditingController(text: e?['code']?.toString() ?? '');
    _city = TextEditingController(text: e?['city']?.toString() ?? '');
    _state = TextEditingController(text: e?['state']?.toString() ?? '');
    _contact = TextEditingController(text: e?['contact']?.toString() ?? '');
    _organisationId = widget.lockedOrganisationId ?? e?['organisationId']?.toString();
    _parentBuilderId = widget.lockedParentBuilderId ?? e?['parentBuilderId']?.toString();
  }

  @override
  void dispose() {
    for (final c in [_name, _code, _city, _state, _contact]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    if (widget.requireParentBuilder && _parentBuilderId == null) {
      setState(() => _error = 'This form requires a parent builder. Return to the parent workspace and try again.');
      return;
    }
    setState(() {
      _submitting = true;
      _error = null;
    });
    final api = context.read<AuthProvider>().api;
    final payload = <String, dynamic>{
      'name': _name.text.trim(),
      'code': _code.text.trim(),
      'city': _city.text.trim(),
      'state': _state.text.trim(),
      'contact': _contact.text.trim(),
      if (widget.existing == null && _organisationId != null)
        'organisationId': _organisationId,
      if (widget.existing == null && _parentBuilderId != null)
        'parentBuilderId': _parentBuilderId,
      if (widget.existing == null) 'isSubBuilder': widget.requireParentBuilder,
    };
    try {
      dynamic response;
      if (widget.existing == null) {
        response = await api.post('/builders', payload);
      } else {
        response = await api.patch('/builders/${widget.existing!['id']}', payload);
      }
      assert(() {
        debugPrint('[creation-debug] builder payload=${{
          'isSubBuilder': payload['isSubBuilder'],
          'parentBuilderId': payload['parentBuilderId'],
          'organisationId': payload['organisationId'],
        }} response=${{
          'id': response is Map ? response['id'] : null,
          'parentBuilderId': response is Map ? response['parentBuilderId'] : null,
          'organisationId': response is Map ? response['organisationId'] : null,
        }}');
        return true;
      }());
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _submitting = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isEdit = widget.existing != null;
    final isSub = _parentBuilderId != null;
    final title = isEdit
        ? (isSub ? 'Edit Sub-builder' : 'Edit Builder')
        : (isSub ? 'Create Sub-builder' : 'Create Builder');

    return Scaffold(
      backgroundColor: BmsColors.pageBg,
      appBar: AppBar(
        backgroundColor: BmsColors.cardBg,
        foregroundColor: BmsColors.primaryText,
        elevation: 0,
        title: Text(title,
            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
        bottom: const PreferredSize(
          preferredSize: Size.fromHeight(1),
          child: Divider(height: 1, color: BmsColors.border),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(32, 28, 32, 40),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700, color: BmsColors.primaryText)),
            const SizedBox(height: 6),
            Text(isEdit ? 'Update builder information and network settings.' : 'Create a builder entity within the authorized network.', style: const TextStyle(color: BmsColors.secondaryText)),
            const SizedBox(height: 24),
            Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (_error != null) ...[
                      Container(
                        margin: const EdgeInsets.only(bottom: 12),
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: BmsColors.errorBg,
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(_error!,
                            style: const TextStyle(
                                color: BmsColors.errorText, fontSize: 12.5)),
                      ),
                    ],
                    if (!isEdit &&
                        widget.lockedOrganisationId == null &&
                        widget.lockedParentBuilderId == null &&
                        widget.organisations.isNotEmpty) ...[
                      DropdownButtonFormField<String?>(
                        initialValue: _organisationId,
                        decoration: const InputDecoration(
                            labelText: 'Parent Organisation (optional)'),
                        items: [
                          const DropdownMenuItem<String?>(
                              value: null,
                              child: Text('Direct Distributor-managed Builder')),
                          ...widget.organisations.map((o) =>
                              DropdownMenuItem<String?>(
                                  value: o['id']?.toString(),
                                  child: Text(o['name']?.toString() ?? ''))),
                        ],
                        onChanged: (v) => setState(() => _organisationId = v),
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (widget.lockedOrganisationId != null) ...[
                      InputDecorator(
                        decoration: const InputDecoration(
                          labelText: 'Inherited Organisation',
                          border: OutlineInputBorder(),
                        ),
                        child: Text(widget.lockedOrganisationName ??
                            widget.lockedOrganisationId!),
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (!isEdit &&
                        widget.lockedParentBuilderId == null &&
                        widget.leadBuilders.isNotEmpty) ...[
                      DropdownButtonFormField<String?>(
                        initialValue: _parentBuilderId,
                        decoration: const InputDecoration(
                            labelText: 'Parent Builder (for Sub-builder)'),
                        items: [
                          const DropdownMenuItem<String?>(
                              value: null, child: Text('None (Lead Builder)')),
                          ...widget.leadBuilders.map((b) =>
                              DropdownMenuItem<String?>(
                                  value: b['id']?.toString(),
                                  child: Text(b['name']?.toString() ?? ''))),
                        ],
                        onChanged: (v) => setState(() => _parentBuilderId = v),
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (widget.lockedParentBuilderId != null) ...[
                      InputDecorator(
                        decoration: const InputDecoration(
                          labelText: 'Parent Builder',
                          border: OutlineInputBorder(),
                        ),
                        child: Text(widget.lockedParentBuilderName ??
                            widget.lockedParentBuilderId!),
                      ),
                      const SizedBox(height: 12),
                    ],
                    TextFormField(
                      controller: _name,
                      decoration:
                          const InputDecoration(labelText: 'Builder Name *'),
                      validator: (v) =>
                          (v == null || v.trim().isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _code,
                      decoration: const InputDecoration(labelText: 'Code'),
                    ),
                    const SizedBox(height: 12),
                    LayoutBuilder(builder: (context, constraints) {
                      final fields = [
                        TextFormField(controller: _city, decoration: const InputDecoration(labelText: 'City')),
                        TextFormField(controller: _state, decoration: const InputDecoration(labelText: 'State')),
                      ];
                      return constraints.maxWidth >= 700
                          ? Row(children: [Expanded(child: fields[0]), const SizedBox(width: 12), Expanded(child: fields[1])])
                          : Column(children: [fields[0], const SizedBox(height: 12), fields[1]]);
                    }),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _contact,
                      decoration: const InputDecoration(labelText: 'Contact'),
                    ),
                    const SizedBox(height: 18),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        OutlinedButton(
                          onPressed: _submitting
                              ? null
                              : () => Navigator.of(context).pop(false),
                          child: const Text('Cancel'),
                        ),
                        const SizedBox(width: 10),
                        FilledButton(
                          onPressed: _submitting ? null : _submit,
                          style: FilledButton.styleFrom(
                              backgroundColor: BmsColors.activeTeal),
                          child: _submitting
                              ? const SizedBox(
                                  width: 16,
                                  height: 16,
                                  child: CircularProgressIndicator(
                                      strokeWidth: 2, color: Colors.white))
                              : Text(
                                  isEdit
                                      ? 'Save Changes'
                                      : (isSub
                                          ? 'Create Sub-builder'
                                          : 'Create Builder')),
                        ),
                      ],
                    ),
                  ],
                ),
            ),
          ],
        ),
      ),
    );
  }
}
