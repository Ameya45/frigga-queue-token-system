import mongoose from 'mongoose';

const ticketSchema = new mongoose.Schema(
  {
    queue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Queue',
      required: true,
      index: true,
    },
    queueDay: {
      type: String,
      required: [true, 'Queue day is required'],
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Queue day must be YYYY-MM-DD'],
    },
    number: {
      type: Number,
      required: [true, 'Ticket number is required'],
    },
    firstName: {
      type: String,
      required: [true, 'First name is required'],
      trim: true,
      maxlength: [50, 'First name must be at most 50 characters'],
    },
    lastName: {
      type: String,
      required: [true, 'Last name is required'],
      trim: true,
      maxlength: [50, 'Last name must be at most 50 characters'],
    },
    age: {
      type: Number,
      required: [true, 'Age is required'],
      min: [0, 'Age must be between 0 and 120'],
      max: [120, 'Age must be between 0 and 120'],
      validate: {
        validator: Number.isInteger,
        message: 'Age must be an integer',
      },
    },
    phone: {
      type: String,
      required: [true, 'Phone is required'],
      trim: true,
      match: [/^\d{10}$/, 'Phone must be exactly 10 digits'],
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
    servingStartedAt: {
      type: Date,
      default: null,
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

ticketSchema.index({ queue: 1, queueDay: 1, status: 1 });
ticketSchema.index({ queue: 1, queueDay: 1, number: 1 }, { unique: true });

ticketSchema.methods.toSafeObject = function toSafeObject() {
  return {
    id: this._id.toString(),
    queue: this.queue,
    queueDay: this.queueDay,
    number: this.number,
    firstName: this.firstName,
    lastName: this.lastName,
    age: this.age,
    phone: this.phone,
    status: this.status,
    createdAt: this.createdAt,
    servingStartedAt: this.servingStartedAt,
    servedAt: this.servedAt,
  };
};

export default mongoose.model('Ticket', ticketSchema);