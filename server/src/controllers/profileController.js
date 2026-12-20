import User from '../models/User.js';

const ALLOWED_PROFILE_FIELDS = ['name', 'email'];

/**
 * GET /api/profile
 * Return the logged-in user's profile (from JWT req.user.id).
 */
export async function getProfile(req, res, next) {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    return res.status(200).json({ user: user.toSafeObject() });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH/PUT /api/profile
 * Update only whitelisted profile fields (name, email) for req.user.id.
 */
export async function updateProfile(req, res, next) {
  try {
    const source = req.body && typeof req.body === 'object' ? req.body : {};
    const updates = {};

    for (const field of ALLOWED_PROFILE_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(source, field)) {
        continue;
      }

      const value = source[field];
      if (typeof value !== 'string' || !value.trim()) {
        return res.status(400).json({ message: `${field} must be a non-empty string` });
      }

      updates[field] = field === 'email' ? value.trim().toLowerCase() : value.trim();
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'No valid updatable fields provided' });
    }

    if (updates.email) {
      const existing = await User.findOne({
        email: updates.email,
        _id: { $ne: req.user.id },
      });
      if (existing) {
        return res.status(409).json({ message: 'An account with that email already exists' });
      }
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    Object.assign(user, updates);
    await user.save();

    return res.status(200).json({
      message: 'Profile updated successfully',
      user: user.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH/PUT /api/profile/password
 * Require currentPassword, verify with bcrypt, and hash/save newPassword.
 */
export async function changePassword(req, res, next) {
  try {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current password and new password are required' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }

    const user = await User.findById(req.user.id).select('+password');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    user.password = newPassword;
    await user.save();

    return res.status(200).json({ message: 'Password updated successfully' });
  } catch (err) {
    next(err);
  }
}
