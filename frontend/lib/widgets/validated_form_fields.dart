import 'package:flutter/material.dart';
import '../utils/form_validators.dart';

class AppEmailField extends StatelessWidget {
  final TextEditingController controller;
  final String label;
  final String hintText;
  final bool requiredField;
  final bool enabled;
  final TextInputAction textInputAction;
  final ValueChanged<String>? onFieldSubmitted;

  const AppEmailField({
    super.key,
    required this.controller,
    this.label = 'Email Address',
    this.hintText = 'name@example.com',
    this.requiredField = true,
    this.enabled = true,
    this.textInputAction = TextInputAction.next,
    this.onFieldSubmitted,
  });

  @override
  Widget build(BuildContext context) {
    return TextFormField(
      controller: controller,
      enabled: enabled,
      keyboardType: TextInputType.emailAddress,
      textInputAction: textInputAction,
      autofillHints: const [AutofillHints.email],
      autocorrect: false,
      enableSuggestions: false,
      onFieldSubmitted: onFieldSubmitted,
      decoration: InputDecoration(
        labelText: label,
        hintText: hintText,
        prefixIcon: const Icon(Icons.email_outlined, size: 20),
        border: const OutlineInputBorder(),
      ),
      validator: (v) => AppValidators.email(v, required: requiredField),
    );
  }
}

class AppIndianMobileField extends StatelessWidget {
  final TextEditingController controller;
  final String label;
  final String hintText;
  final bool requiredField;
  final bool enabled;
  final TextInputAction textInputAction;
  final ValueChanged<String>? onFieldSubmitted;

  const AppIndianMobileField({
    super.key,
    required this.controller,
    this.label = 'Mobile Number',
    this.hintText = '9876543210',
    this.requiredField = true,
    this.enabled = true,
    this.textInputAction = TextInputAction.next,
    this.onFieldSubmitted,
  });

  @override
  Widget build(BuildContext context) {
    return TextFormField(
      controller: controller,
      enabled: enabled,
      keyboardType: TextInputType.phone,
      textInputAction: textInputAction,
      autofillHints: const [AutofillHints.telephoneNumber],
      inputFormatters: AppValidators.indianMobileInputFormatters,
      onFieldSubmitted: onFieldSubmitted,
      decoration: InputDecoration(
        labelText: label,
        hintText: hintText,
        prefixIcon: const Icon(Icons.phone_android_outlined, size: 20),
        prefixText: '+91 ',
        border: const OutlineInputBorder(),
      ),
      validator: (v) => AppValidators.indianMobile(v, required: requiredField),
    );
  }
}

class AppPasswordField extends StatefulWidget {
  final TextEditingController controller;
  final String label;
  final bool requiredField;
  final bool validatePolicy;
  final bool showPolicyHint;
  final bool enabled;
  final Iterable<String> autofillHints;
  final TextInputAction textInputAction;
  final ValueChanged<String>? onFieldSubmitted;
  final FormFieldValidator<String>? customValidator;

  const AppPasswordField({
    super.key,
    required this.controller,
    this.label = 'Password',
    this.requiredField = true,
    this.validatePolicy = true,
    this.showPolicyHint = true,
    this.enabled = true,
    this.autofillHints = const [AutofillHints.newPassword],
    this.textInputAction = TextInputAction.next,
    this.onFieldSubmitted,
    this.customValidator,
  });

  @override
  State<AppPasswordField> createState() => _AppPasswordFieldState();
}

class _AppPasswordFieldState extends State<AppPasswordField> {
  bool _obscure = true;

  @override
  Widget build(BuildContext context) {
    return TextFormField(
      controller: widget.controller,
      enabled: widget.enabled,
      obscureText: _obscure,
      keyboardType: TextInputType.visiblePassword,
      textInputAction: widget.textInputAction,
      autofillHints: widget.autofillHints,
      autocorrect: false,
      enableSuggestions: false,
      onFieldSubmitted: widget.onFieldSubmitted,
      decoration: InputDecoration(
        labelText: widget.label,
        helperText: widget.showPolicyHint
            ? 'Minimum 10 characters (spaces & passphrases supported)'
            : null,
        helperMaxLines: 2,
        prefixIcon: const Icon(Icons.lock_outline, size: 20),
        suffixIcon: IconButton(
          tooltip: _obscure ? 'Show password' : 'Hide password',
          icon: Icon(
            _obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined,
            size: 20,
          ),
          onPressed: () => setState(() => _obscure = !_obscure),
        ),
        border: const OutlineInputBorder(),
      ),
      validator: widget.customValidator ??
          (v) {
            if (!widget.validatePolicy) {
              if (widget.requiredField && (v ?? '').isEmpty) {
                return '${widget.label} is required';
              }
              return null;
            }
            return AppValidators.password(v, required: widget.requiredField);
          },
    );
  }
}

class AppConfirmPasswordField extends StatefulWidget {
  final TextEditingController controller;
  final TextEditingController passwordController;
  final String label;
  final bool enabled;
  final TextInputAction textInputAction;
  final ValueChanged<String>? onFieldSubmitted;

  const AppConfirmPasswordField({
    super.key,
    required this.controller,
    required this.passwordController,
    this.label = 'Confirm Password',
    this.enabled = true,
    this.textInputAction = TextInputAction.done,
    this.onFieldSubmitted,
  });

  @override
  State<AppConfirmPasswordField> createState() =>
      _AppConfirmPasswordFieldState();
}

class _AppConfirmPasswordFieldState extends State<AppConfirmPasswordField> {
  bool _obscure = true;

  @override
  Widget build(BuildContext context) {
    return TextFormField(
      controller: widget.controller,
      enabled: widget.enabled,
      obscureText: _obscure,
      keyboardType: TextInputType.visiblePassword,
      textInputAction: widget.textInputAction,
      autocorrect: false,
      enableSuggestions: false,
      onFieldSubmitted: widget.onFieldSubmitted,
      decoration: InputDecoration(
        labelText: widget.label,
        prefixIcon: const Icon(Icons.lock_reset_outlined, size: 20),
        suffixIcon: IconButton(
          tooltip: _obscure ? 'Show password' : 'Hide password',
          icon: Icon(
            _obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined,
            size: 20,
          ),
          onPressed: () => setState(() => _obscure = !_obscure),
        ),
        border: const OutlineInputBorder(),
      ),
      validator: (v) =>
          AppValidators.confirmPassword(v, widget.passwordController.text),
    );
  }
}

class AppPersonNameField extends StatelessWidget {
  final TextEditingController controller;
  final String label;
  final bool requiredField;
  final bool enabled;
  final TextInputAction textInputAction;

  const AppPersonNameField({
    super.key,
    required this.controller,
    this.label = 'Full Name',
    this.requiredField = true,
    this.enabled = true,
    this.textInputAction = TextInputAction.next,
  });

  @override
  Widget build(BuildContext context) {
    return TextFormField(
      controller: controller,
      enabled: enabled,
      keyboardType: TextInputType.name,
      textCapitalization: TextCapitalization.words,
      textInputAction: textInputAction,
      autofillHints: const [AutofillHints.name],
      decoration: InputDecoration(
        labelText: label,
        prefixIcon: const Icon(Icons.person_outline, size: 20),
        border: const OutlineInputBorder(),
      ),
      validator: (v) =>
          AppValidators.personName(v, label: label, required: requiredField),
    );
  }
}

class AppSubmitButton extends StatelessWidget {
  final bool loading;
  final String label;
  final VoidCallback? onPressed;
  final Color? backgroundColor;

  const AppSubmitButton({
    super.key,
    required this.loading,
    required this.label,
    required this.onPressed,
    this.backgroundColor,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 46,
      child: FilledButton(
        style: backgroundColor != null
            ? FilledButton.styleFrom(backgroundColor: backgroundColor)
            : null,
        onPressed: loading ? null : onPressed,
        child: loading
            ? const SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: Colors.white,
                ),
              )
            : Text(label),
      ),
    );
  }
}
