import mongoose from 'mongoose';
import User from './User.js';

const queueSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    name: {
      type: String,
      required: [true, 'Queue name is required'],
      trim: true,
    },
    slug: {
      type: String,
      required: [true, 'Queue slug is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^[a-z0-9-]{3,40}$/,
        'Slug must be 3-40 characters using lowercase letters, numbers, and hyphens',
      ],
    },
    isOpen: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

queueSchema.index({ owner: 1 });

queueSchema.methods.toSafeObject = function toSafeObject() {
  return {
    id: this._id.toString(),
    name: this.name,
    slug: this.slug,
    isOpen: this.isOpen,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export default mongoose.model('Queue', queueSchema);