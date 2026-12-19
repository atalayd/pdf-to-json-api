/**
 * Pre-built JSON Schema for residential / commercial lease extraction.
 *
 * Targets the PropTech wedge: rent, term, parties, deposit, fees. Tuned to
 * survive both standardized templates (e.g. NYC rider) and bespoke leases.
 */
export const leaseSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "Lease",
  description: "Residential or commercial lease extraction schema.",
  type: "object",
  additionalProperties: false,
  required: ["monthlyRentAmount", "currency", "startDate"],
  properties: {
    propertyAddress: { type: ["string", "null"] },
    unitNumber: { type: ["string", "null"] },
    monthlyRentAmount: {
      type: "number",
      description: "Base monthly rent in the lease's currency.",
    },
    currency: {
      type: "string",
      description: "ISO-4217 currency code (e.g. USD).",
      pattern: "^[A-Z]{3}$",
    },
    securityDepositAmount: { type: ["number", "null"] },
    startDate: {
      type: "string",
      description: "Lease commencement date (ISO-8601).",
      format: "date",
    },
    endDate: {
      type: ["string", "null"],
      format: "date",
      description: "Null if month-to-month or evergreen.",
    },
    termMonths: {
      type: ["integer", "null"],
      minimum: 1,
      description: "Length of the initial term in months.",
    },
    landlord: {
      type: ["object", "null"],
      additionalProperties: false,
      properties: {
        name: { type: "string" },
        email: { type: ["string", "null"], format: "email" },
        phone: { type: ["string", "null"] },
        address: { type: ["string", "null"] },
      },
      required: ["name"],
    },
    tenants: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name"],
        properties: {
          name: { type: "string" },
          email: { type: ["string", "null"], format: "email" },
        },
      },
    },
    petsAllowed: { type: ["boolean", "null"] },
    petFeeAmount: { type: ["number", "null"] },
    parkingIncluded: { type: ["boolean", "null"] },
    utilitiesIncluded: {
      type: "array",
      items: {
        type: "string",
        enum: [
          "water",
          "gas",
          "electricity",
          "trash",
          "internet",
          "heat",
          "sewer",
          "other",
        ],
      },
      description:
        "Utilities the landlord pays for. Empty array means tenant pays all.",
    },
    lateFeeAmount: { type: ["number", "null"] },
    renewalNotes: { type: ["string", "null"] },
  },
} as const;
