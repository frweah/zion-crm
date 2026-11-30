"use client";

import { useActionState } from "react";

import { updateClient, type DetailState } from "./actions";

/**
 * Who this person is, edited in one place (client record brief, B3).
 *
 * The rail says the name, the number, the email and who is around them on
 * every section of the record, and says none of it twice: every fact on it
 * links here, and this is the only form that writes them. It opens over
 * whichever section somebody was on, so correcting a phone number on the way
 * to a note does not lose the note.
 *
 * It is a sheet rather than a section because an identity is not a place in
 * the record - it is the thing the record is about, and a seventh section for
 * it would be the Profile tab this brief is removing.
 *
 * The date of birth and the address are not here: they are restricted, read
 * through the function that writes the access log, and they keep their own
 * panel beside this one for that reason.
 */
const IDENTITY_FIELDS = [
  "name",
  "agency_id",
  "gender",
  "phone",
  "no_phone_reason",
  "email",
  "unit",
  "preferred_locations",
  "job_search_email",
].join(" ");

const initial: DetailState = { error: null, ok: null };

export function IdentitySheet({
  client,
  canEdit,
}: {
  client: {
    id: string;
    name: string;
    agency_id: string;
    gender: string | null;
    phone: string;
    no_phone_reason: string;
    email: string;
    unit: string;
    preferred_locations: string;
    job_search_email: string;
  };
  canEdit: boolean;
}) {
  const [state, action, pending] = useActionState(updateClient, initial);

  return (
    <div className="card">
      <h3>Who they are</h3>
      {state.error && <p className="alert bad">{state.error}</p>}
      {state.ok && <p className="alert ok">{state.ok}</p>}

      <form action={action}>
        <input type="hidden" name="id" value={client.id} />
        <input type="hidden" name="fields" value={IDENTITY_FIELDS} />

        <div className="row2">
          <label className="field" style={{ flex: 2 }}>
            Full name
            <input name="name" defaultValue={client.name} disabled={!canEdit} required />
          </label>
          <label className="field">
            Agency client ID
            <input name="agency_id" defaultValue={client.agency_id} disabled={!canEdit} />
          </label>
          <label className="field">
            Gender
            <input name="gender" defaultValue={client.gender ?? ""} disabled={!canEdit} />
          </label>
        </div>

        <div className="row2" style={{ marginTop: 10 }}>
          <label className="field">
            Phone
            <input name="phone" defaultValue={client.phone} disabled={!canEdit} />
          </label>
          {/*
            The box the database has asked for since 0314 and no screen on the
            record offered: a client with no number has to say why, and until
            now the only form that asked was the one that takes a client on.
            Clearing a number without answering this was refused by a sentence
            nobody could act on from here.
          */}
          <label className="field" style={{ flex: 2 }}>
            If there is no number, why
            <input
              name="no_phone_reason"
              defaultValue={client.no_phone_reason}
              placeholder="In a shelter, no phone of their own…"
              disabled={!canEdit}
            />
          </label>
          <label className="field" style={{ flex: 2 }}>
            Email
            <input name="email" type="email" defaultValue={client.email} disabled={!canEdit} />
          </label>
        </div>

        <div className="row2" style={{ marginTop: 10 }}>
          <label className="field">
            Unit
            <input name="unit" defaultValue={client.unit} disabled={!canEdit} />
          </label>
          <label className="field" style={{ flex: 2 }}>
            Will work in
            <input
              name="preferred_locations"
              defaultValue={client.preferred_locations}
              placeholder="Towns or areas"
              disabled={!canEdit}
            />
          </label>
          {/* From the job-search spreadsheet (0117). The alias's password is
              not kept in the CRM. */}
          <label className="field" style={{ flex: 2 }}>
            Job-search email
            <input
              name="job_search_email"
              type="email"
              defaultValue={client.job_search_email}
              placeholder="The alias they apply from"
              disabled={!canEdit}
            />
          </label>
        </div>

        {canEdit && (
          <div style={{ marginTop: 12 }}>
            <button className="btn" type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
