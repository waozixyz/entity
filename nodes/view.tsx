import { signal, viewport } from "ziran/ui";
import { Dialog, DialogActions, DialogBody } from "../../../../modules/ui/dialog";
import { nodeOrigin } from "../../../../modules/mesh/origin";
import { byteLength } from "../../../../modules/text/utf8";
import { t } from "../locale";
import { nodesControl, nodeLimit } from "../profile/model";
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
  const detail = () => nodeIndex(profile.value.nodes, selected.value) >= 0;
  const preferred = () => profile.value.nodes[profile.value.preferred];

  function resetView() {
    selected.value = "";
    adding.value = false;
    address.value = "";
    submitted.value = "";
    invalid.value = false;
  }

  function back() {
    if (profileWriting.value) {
      return;
    }
    if (!adding.value && !detail()) {
      open.value = false;
    }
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
    finishAdd();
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
        disabled={!editable()}
        onClick={() => {
          resetView();
          owner.value = profile.value.owner_id;
          open.value = true;
        }}
      >
        {label("nodes")}
      </button>
      <Dialog
        id="entity-nodes"
        open={isOpen}
        width={() => Math.max(1, Math.min(440, viewport().width - 32))}
        label={() => label("nodes")}
        onCancel={back}
        scrollable={true}
      >
        <h2>{label("nodes")}</h2>
        <DialogBody>
          <p role="alert" when={profileStatus.value === "write-error"}>
            {label("save_error")}
          </p>
          <div when={!detail() && !adding.value} className="entity-nodes-list">
            {profile.value.nodes.map((origin, index) => (
              <button
                key={origin}
                id={"entity-node-" + index}
                disabled={!editable()}
                onClick={() => {
                  selected.value = origin;
                }}
              >
                {origin}
                <span when={origin === preferred()}> · {label("node_default")}</span>
              </button>
            ))}
            <button
              id="entity-node-add"
              when={profile.value.nodes.length < nodeLimit}
              disabled={!editable()}
              onClick={() => {
                adding.value = true;
              }}
            >
              {label("node_add")}
            </button>
          </div>
          <div when={detail()} className="entity-nodes-list">
            <p className="entity-node-origin">{selected.value}</p>
            <p when={selected.value === preferred()}>{label("node_default")}</p>
            <button
              id="entity-node-default"
              when={selected.value !== preferred()}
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
          <button id="entity-node-back" disabled={profileWriting.value} onClick={back}>
            {label("back")}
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
    </section>
  );
}
