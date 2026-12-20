import mongoose from 'mongoose';

const ticketSchema = new mongoose.Schema(
  {
    queue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Queue',
      required: true,
      index: true,
    },
    number: {
      type: Number,
      required: [true, 'Ticket number is required'],
    },
    customerName: {
      type: String,
      required: [true, 'Customer name is required'],
      trim: true,
    },
    status: {
      type: String,
      enum: ['waiting', 'serving', 'done', 'skipped'],
      default: 'waiting',
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
    servedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

ticketSchema.index({ queue: 1, status: 1 });
ticketSchema.index({ queue: 1, number: 1 }, { unique: true });

ticketSchema.methods.toSafeObject = function toSafeObject() {
  return {
    id: this._id.toString(),
    queue: this.queue,
    number: this.number,
    customerName: this.customerName,
    status: this.status,
    createdAt: this.createdAt,
    servedAt: this.servedAt,
  };
};

export default mongoose.model('Ticket', ticketSchema);