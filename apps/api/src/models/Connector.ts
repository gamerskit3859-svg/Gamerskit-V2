import mongoose, { Schema } from "mongoose";

/** An app that asked to connect (Claude registers itself). Harmless until an admin allows it. */
const ConnectorClientSchema = new Schema(
  {
    clientId: { type: String, required: true, unique: true, index: true },
    name: { type: String, default: "" },
    info: { type: Schema.Types.Mixed, required: true },
    // Removed a day later unless an admin connected it.
    expireAt: { type: Date },
  },
  { timestamps: true },
);
ConnectorClientSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

/** One trip through the "Allow Claude?" page. Codes are stored hashed. */
const ConnectorRequestSchema = new Schema(
  {
    requestHash: { type: String, required: true, unique: true, index: true },
    clientId: { type: String, required: true },
    clientName: { type: String, default: "" },
    redirectUri: { type: String, required: true },
    state: { type: String },
    codeChallenge: { type: String, required: true },
    // Set once an admin says yes.
    codeHash: { type: String, index: true },
    adminId: { type: Schema.Types.ObjectId, ref: "User" },
    access: { type: String, enum: ["full", "view"] },
    expireAt: { type: Date, required: true },
  },
  { timestamps: true },
);
ConnectorRequestSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

/** A live connection. Tokens are stored hashed, so the database alone opens nothing. */
const ConnectorGrantSchema = new Schema(
  {
    clientId: { type: String, required: true },
    clientName: { type: String, default: "" },
    adminId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    access: { type: String, enum: ["full", "view"], required: true },
    accessHash: { type: String, required: true, unique: true, index: true },
    accessExpiresAt: { type: Date, required: true },
    refreshHash: { type: String, required: true, index: true },
    // The refresh token before this one, for a reply that got lost on its way.
    previousRefreshHash: { type: String, index: true },
    refreshedAt: { type: Date },
    lastUsedAt: { type: Date },
    expireAt: { type: Date, required: true },
  },
  { timestamps: true },
);
ConnectorGrantSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

/** What was changed through a connection, kept after it is disconnected. */
const ConnectorActionSchema = new Schema(
  {
    at: { type: Date, default: Date.now, index: true },
    grantId: { type: Schema.Types.ObjectId },
    adminEmail: { type: String },
    tool: { type: String, required: true },
    summary: { type: String, required: true },
    input: { type: Schema.Types.Mixed },
    // The changed values as they were, to put back by hand if need be.
    before: { type: Schema.Types.Mixed },
    ok: { type: Boolean, required: true },
  },
  { minimize: false },
);

export const ConnectorClientModel =
  mongoose.models.ConnectorClient ?? mongoose.model("ConnectorClient", ConnectorClientSchema);
export const ConnectorRequestModel =
  mongoose.models.ConnectorRequest ?? mongoose.model("ConnectorRequest", ConnectorRequestSchema);
export const ConnectorGrantModel =
  mongoose.models.ConnectorGrant ?? mongoose.model("ConnectorGrant", ConnectorGrantSchema);
export const ConnectorActionModel =
  mongoose.models.ConnectorAction ?? mongoose.model("ConnectorAction", ConnectorActionSchema);
