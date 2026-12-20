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
    },
    lastIssued: {
      type: Number,
      default: 0,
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
    lastIssued: this.lastIssued,
    isOpen: this.isOpen,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export default mongoose.model('Queue', queueSchema);