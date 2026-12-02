export function validateLogin(values) {
  const errors = {};

  if (!values.email.trim()) {
    errors.email = 'Enter your email address.';
  } else if (values.email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }

  if (!values.password.trim()) {
    errors.password = 'Enter your password.';
  } else if (new TextEncoder().encode(values.password).length > 72) {
    errors.password = 'Password must not exceed 72 UTF-8 bytes.';
  }

  return errors;
}

export function validateRegister(values) {
  const errors = {};
  const name = values.name.trim();
  const username = values.username.trim();
  const email = values.email.trim();

  if (name.length < 2 || name.length > 80) {
    errors.name = 'Name must contain between 2 and 80 characters.';
  }

  if (!/^[a-zA-Z0-9_]{3,30}$/.test(username)) {
    errors.username = 'Use 3 to 30 letters, numbers or underscores, without @.';
  }

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address of up to 254 characters.';
  }

  if (!values.password.trim()) {
    errors.password = 'Enter your password.';
  } else if ([...values.password].length < 8) {
    errors.password = 'Password must contain at least 8 characters.';
  } else if (new TextEncoder().encode(values.password).length > 72) {
    errors.password = 'Password must not exceed 72 UTF-8 bytes.';
  }

  if (!values.confirmPassword) {
    errors.confirmPassword = 'Confirm your password.';
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return errors;
}

export function validatePasswordChange(values) {
  const errors = {};

  if (!values.currentPassword.trim()) {
    errors.currentPassword = 'Enter your current password.';
  } else if (new TextEncoder().encode(values.currentPassword).length > 72) {
    errors.currentPassword = 'Password must not exceed 72 UTF-8 bytes.';
  }

  if (!values.newPassword.trim()) {
    errors.newPassword = 'Enter your new password.';
  } else if ([...values.newPassword].length < 8) {
    errors.newPassword = 'Password must contain at least 8 characters.';
  } else if (new TextEncoder().encode(values.newPassword).length > 72) {
    errors.newPassword = 'Password must not exceed 72 UTF-8 bytes.';
  } else if (values.currentPassword === values.newPassword) {
    errors.newPassword = 'New password must differ from the current password.';
  }

  if (!values.confirmPassword) {
    errors.confirmPassword = 'Confirm your new password.';
  } else if (values.confirmPassword !== values.newPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return errors;
}
