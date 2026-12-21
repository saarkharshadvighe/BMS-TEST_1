import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/builder_form_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisation_form_screen.dart';
import 'business_onboarding_dialog.dart';
import 'business_role_config.dart';

/// Opens the full-page "Add …" flow (the same OrganisationFormScreen /
/// BuilderFormScreen the Distributor's directories push) for [type]:
///
/// * `ORGANISATION` / `BUILDER` from a Distributor workspace;
/// * `SUB_ORGANISATION` / `BUILDER` from an Organisation admin's own workspace;
/// * `SUB_BUILDER` from a lead Builder admin's own workspace.
///
/// In Organisation/Builder workspaces the parent is locked to the signed-in
/// admin's own business and shown as read-only text; the backend takes the
/// scope from the JWT. Returns true when a business was created, after showing
/// a confirmation with an "Invite administrator now" action.
Future<bool> openAddBusinessPage(BuildContext context, String type) async {
  final messenger = ScaffoldMessenger.maybeOf(context);
  final auth = context.read<AuthProvider>();
  final brand = context.read<BrandingProvider>();
  final api = auth.api;
  final ws = auth.workspace ?? const <String, dynamic>{};
  final navigator = Navigator.of(context);

  // Limit / usage for this type, from the same endpoint as the Quick Actions.
  Map<String, dynamic>? limits;
  try {
    final res = await api.get('/admin/invitations/allowed-business-types');
    final types = res is Map ? res['types'] : null;
    if (types is List) {
      for (final t in types.whereType<Map>()) {
        if (t['type']?.toString() == type) limits = Map<String, dynamic>.from(t);
      }
    }
  } catch (_) {
    // The backend still enforces the limit on create.
  }
  final limit = limits?['limit'];
  final usageLine = limit == null ? null : '${limits?['used'] ?? 0} of $limit ${businessTypePlural(type)} used';
  final blockedReason = limits != null && limits['allowed'] == false
      ? (limits['reason']?.toString() ?? 'Limit reached')
      : null;

  Widget? page;
  if (ws['role'] == 'distributor_admin') {
    // Distributor: the existing Distributor page, unchanged.
    if (type == 'ORGANISATION') {
      page = OrganisationFormScreen(defaultDistributorId: ws['distributorId']?.toString());
    } else if (type == 'BUILDER') {
      List<dynamic> orgs = const [];
      try {
        orgs = List<dynamic>.from(await api.get('/organisations') as List);
      } catch (_) {}
      page = BuilderFormScreen(organisations: orgs);
    }
  } else {
    final ownId = ws[type == 'SUB_BUILDER' ? 'builderId' : 'organisationId']?.toString();
    if (ownId == null || ownId.isEmpty) return false;
    String ownName = type == 'SUB_BUILDER' ? 'your builder' : 'your organisation';
    try {
      final rec = await api.get(type == 'SUB_BUILDER' ? '/builders/$ownId' : '/organisations/$ownId');
      if (rec is Map && (rec['name']?.toString().isNotEmpty ?? false)) ownName = rec['name'].toString();
    } catch (_) {}
    final networkName = brand.distributorId != null && brand.companyName.trim().isNotEmpty
        ? brand.companyName.trim()
        : null;
    final scopeLine = networkName == null ? 'Under $ownName' : 'Under $ownName · $networkName network';
    switch (type) {
      case 'SUB_ORGANISATION':
        page = OrganisationFormScreen(
          lockedParentOrganisationId: ownId,
          lockedParentOrganisationName: ownName,
          requireParentOrganisation: true,
          scopeLine: scopeLine,
          usageLine: usageLine,
          blockedReason: blockedReason,
        );
      case 'BUILDER':
        page = BuilderFormScreen(
          lockedOrganisationId: ownId,
          lockedOrganisationName: ownName,
          scopeLine: scopeLine,
          usageLine: usageLine,
          blockedReason: blockedReason,
        );
      case 'SUB_BUILDER':
        page = BuilderFormScreen(
          lockedParentBuilderId: ownId,
          lockedParentBuilderName: ownName,
          requireParentBuilder: true,
          scopeLine: scopeLine,
          usageLine: usageLine,
          blockedReason: blockedReason,
        );
    }
  }
  if (page == null) return false;
  final result = await navigator.push<Object?>(MaterialPageRoute(builder: (_) => page!));
  if (result == null || result == false) return false;
  showBusinessCreated(navigator, messenger, result);
  return true;
}

/// Plain label for a created/listed business record.
String businessRecordLabel(Map<String, dynamic> record) {
  if (record.containsKey('parentBuilderId') || record.containsKey('isSubBuilder') || record.containsKey('code')) {
    return record['parentBuilderId'] != null || record['isSubBuilder'] == true ? 'Sub-builder' : 'Builder';
  }
  return record['parentOrganisationId'] != null || record['isSubOrganisation'] == true
      ? 'Sub-organisation'
      : 'Organisation';
}

/// Confirms a successful create and offers to invite the new business's
/// administrator straight away (the invite dialog opens with it selected).
/// [result] is what the form popped: the created record, or `true`.
void showBusinessCreated(NavigatorState navigator, ScaffoldMessengerState? messenger, Object? result) {
  if (messenger == null) return;
  final record = result is Map ? Map<String, dynamic>.from(result) : null;
  final id = record?['id']?.toString();
  final name = record?['name']?.toString();
  final label = record == null ? 'Business' : businessRecordLabel(record);
  messenger
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(
      key: const ValueKey('business-created-snackbar'),
      duration: const Duration(seconds: 10),
      content: Text(name == null || name.isEmpty ? '$label created' : '$label "$name" created'),
      action: id == null
          ? null
          : SnackBarAction(
              label: 'Invite administrator now',
              onPressed: () {
                if (!navigator.mounted) return;
                showDialog<bool>(
                  context: navigator.context,
                  builder: (_) => BusinessOnboardingDialog(
                    existingOnly: true,
                    initialExistingBusinessId: id,
                  ),
                );
              },
            ),
    ));
}
