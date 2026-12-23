import { signal, viewport } from "ziran";
import { Snackbar } from "ziran/mui/snackbar";
import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import { nodeOrigin } from "ziran/mesh/origin";
import { byteLength } from "ziran/text/utf8";
import { t } from "../locale";
import { defaultNode, nodesControl, nodeLimit } from "../profile/model";
import {
  editNodes,
  profile,
  profileEditable,
  profileStatus,
  profileWriting
} from "../profile/state";

function nodeIndex(nodes: string[], origin: string): number {
  for (let index = 0; index < nodes.length; index++) {
    if (nodes[index] === origin) {
      return index;
    }
  }
  return -1;
}

export function Nodes(props: { active: () => boolean; locale: () => number }) {
  const open = signal(false),
    owner = signal("");
  const selected = signal(""),
    adding = signal(false),
    address = signal("");
  const invalid = signal(false),
    submitted = signal("");
  const label = (key: string) => t(props.locale(), key);
  const editable = () => profileEditable.value && !profileWriting.value;
  const isOpen = () =>
    open.value &&
    props.active() &&
    owner.value === profile.value.owner_id &&
    profileStatus.value !== "pending" &&
    profileStatus.value !== "read-error";
  const preferred = () => profile.value.nodes[profile.value.preferred];

  function resetView() {
    selected.value = "";
    adding.value = false;
    address.value = "";
    submitted.value = "";
    invalid.value = false;
  }

  function close() {
    if (profileWriting.value) {
      return;
    }
    open.value = false;
    resetView();
  }

  function finishAdd(): boolean {
    if (submitted.value === "" || profileWriting.value) {
      return false;
    }
    if (nodeIndex(profile.value.nodes, submitted.value) >= 0) {
      resetView();
    } else {
      submitted.value = "";
    }
    return true;
  }

  function addNode() {
    if (!editable()) {
      return;
    }
    const origin = nodeOrigin(address.value);
    invalid.value = origin === "" || byteLength(origin) > 255;
    if (invalid.value) {
      return;
    }
    if (nodeIndex(profile.value.nodes, origin) >= 0) {
      resetView();
      return;
    }
    submitted.value = origin;
    append(origin);
    finishAdd();
  }

  function append(origin: string) {
    editNodes((value) => {
      if (nodeIndex(value.nodes, origin) >= 0) {
        return true;
      }
      if (value.nodes.length >= nodeLimit) {
        return false;
      }
      value.nodes.push(origin);
      return true;
    });
  }

  function makeDefault() {
    const origin = selected.value;
    editNodes((value) => {
      const index = nodeIndex(value.nodes, origin);
      if (index < 0) {
        return false;
      }
      value.preferred = index;
      return true;
    });
  }

  function removeNode() {
    const origin = selected.value;
    editNodes((value) => {
      const index = nodeIndex(value.nodes, origin);
      if (index < 0) {
        return true;
      }
      if (value.nodes.length <= 1) {
        return false;
      }
      const nodes = value.nodes;
      value.nodes = [];
      for (let at = 0; at < nodes.length; at++) {
        if (at !== index) {
          value.nodes.push(nodes[at]);
        }
      }
      if (value.preferred > index || value.preferred >= value.nodes.length) {
        value.preferred--;
      }
      return true;
    });
  }

  return (
    <section
      when={
        profileStatus.value !== "pending" &&
        profileStatus.value !== "read-error" &&
        (profile.value.controls & nodesControl) !== 0
      }
    >
      <button
        id="entity-nodes-open"
        className="mui-icon-button"
        aria-label={label("nodes")}
        title={label("nodes")}
        disabled={!editable()}
        onClick={() => {
          resetView();
          owner.value = profile.value.owner_id;
          open.value = true;
        }}
      >
        <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
          <path
            d="M12 7L5 17M12 7L19 17M5 17L19 17"
            fill="none"
            stroke="currentColor"
            stroke-width={2}
            stroke-linecap="round"
          />
          <path
            d="M14.5 5A2.5 2.5 0 0 0 9.5 5A2.5 2.5 0 0 0 14.5 5 M7.5 17A2.5 2.5 0 0 0 2.5 17A2.5 2.5 0 0 0 7.5 17 M21.5 17A2.5 2.5 0 0 0 16.5 17A2.5 2.5 0 0 0 21.5 17"
            fill="currentColor"
          />
        </svg>
      </button>
      <Dialog
        id="entity-nodes"
        open={isOpen}
        width={() => Math.max(1, Math.min(440, viewport().width - 32))}
        label={() => label("nodes")}
        closeLabel={() => label("close")}
        onCancel={close}
        scrollable={true}
      >
        <h2>{label("nodes")}</h2>
        <DialogBody>
          <div className="entity-nodes-list" role="list">
            {profile.value.nodes.map((origin, index) => (
              <div key={origin} className="entity-node-row" role="listitem">
                <div
                  className={
                    origin === preferred()
                      ? "entity-node entity-node-default"
                      : "entity-node"
                  }
                >
                  <button
                    id={"entity-node-" + index}
                    className="entity-node-address"
                    aria-pressed={selected.value === origin}
                    aria-label={
                      origin === preferred()
                        ? label("node_default") + ": " + origin
                        : origin
                    }
                    disabled={!editable()}
                    onClick={() => {
                      adding.value = false;
                      selected.value = selected.value === origin ? "" : origin;
                    }}
                  >
                    {origin}
                  </button>
                </div>
                <div className="entity-node-actions" when={selected.value === origin}>
                  <button
                    id="entity-node-default"
                    when={origin !== preferred()}
                    disabled={!editable()}
                    onClick={makeDefault}
                  >
                    {label("node_make_default")}
                  </button>
                  <button
                    id="entity-node-remove"
                    when={profile.value.nodes.length > 1}
                    disabled={!editable()}
                    onClick={removeNode}
                  >
                    {label("node_remove")}
                  </button>
                </div>
              </div>
            ))}
            <button
              id="entity-node-add"
              className="entity-node-add"
              when={!adding.value && profile.value.nodes.length < nodeLimit}
              disabled={!editable()}
              onClick={() => {
                selected.value = "";
                adding.value = true;
              }}
            >
              {label("node_add")}
            </button>
            <button
              id="entity-node-offer"
              className="entity-node-add"
              when={
                !adding.value &&
                nodeIndex(profile.value.nodes, defaultNode) < 0 &&
                profile.value.nodes.length < nodeLimit
              }
              disabled={!editable()}
              onClick={() => append(defaultNode)}
            >
              {() => label("node_add") + ": " + defaultNode}
            </button>
          </div>
          <div when={adding.value} onFrame={finishAdd}>
            <label htmlFor="entity-node-address">{label("node_address")}</label>
            <input
              id="entity-node-address"
              type="url"
              autoFocus={true}
              maxlength={255}
              disabled={!editable()}
              value={address.value}
              aria-invalid={invalid.value}
              onInput={(value) => {
                address.value = value;
                invalid.value = false;
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter") {
                  return false;
                }
                addNode();
                return true;
              }}
            />
            <p role="alert" when={invalid.value}>
              {label("node_invalid")}
            </p>
          </div>
        </DialogBody>
        <DialogActions>
          <button
            id="entity-node-close"
            className="mui-outlined"
            disabled={profileWriting.value}
            onClick={close}
          >
            {label("close")}
          </button>
          <button
            id="entity-node-save"
            className="mui-filled"
            when={adding.value}
            disabled={!editable() || address.value === ""}
            onClick={addNode}
          >
            {label("save")}
          </button>
        </DialogActions>
      </Dialog>
      <Snackbar
        id="entity-nodes-error"
        open={() => isOpen() && profileStatus.value === "write-error"}
        message={() => label("save_error")}
        closeLabel={() => label("close")}
        autoHideDuration={8000}
      />
    </section>
  );
}
