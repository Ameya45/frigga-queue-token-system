import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema({
  queue: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Queue',
    required: true,
  },
  day: {
    type: String,
    required: true,
  },
  seq: {
    type: Number,
    default: 0,
  },
});

counterSchema.index({ queue: 1, day: 1 }, { unique: true });

export default mongoose.model('Counter', counterSchema);
