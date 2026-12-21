import 'package:flutter/widgets.dart';

/// Refetches a page's data when the app (or browser tab) comes back to the
/// foreground, so changes made elsewhere — for example an invited
/// administrator activating their account — show without a manual reload.
/// Pages also load in initState (when opened) and keep a refresh button.
mixin RefetchOnResume<T extends StatefulWidget> on State<T> {
  AppLifecycleListener? _resumeListener;

  /// Reloads the page's data.
  Future<void> refetch();

  @override
  void initState() {
    super.initState();
    _resumeListener = AppLifecycleListener(onResume: () {
      if (mounted) refetch();
    });
  }

  @override
  void dispose() {
    _resumeListener?.dispose();
    super.dispose();
  }
}
