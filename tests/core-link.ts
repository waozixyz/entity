import { print } from "ziran";
import {
  deviceInvitation,
  readDeviceInvitation,
  coreChallenge,
  coreFrames,
  newCoreLink,
  coreInvitation,
  readCoreInvitation,
  sealCoreChoice,
  openCoreChoice,
} from "../account/pairing/core";
export function main(): void {
  const core = {
    device: "a".repeat(64),
    accountId: "b".repeat(64),
    privateKey: [1, 2, 3, 4],
    app: "photos",
  };
  const phone = { ...core, device: "c".repeat(64) };
  const link = newCoreLink(core, "192.168.1.2:23456", 100);
  const invite = deviceInvitation(core, link.endpoint, 100);
  const peer = readDeviceInvitation("photos", phone.device, invite.code, 101);
  if (
    !peer ||
    peer.secret !== invite.link.secret ||
    invite.pin.length !== 6 ||
    readDeviceInvitation("other", phone.device, invite.code, 101) ||
    readDeviceInvitation("photos", core.device, invite.code, 101) ||
    readDeviceInvitation("photos", phone.device, invite.code, 690) ||
    readDeviceInvitation(
      "photos",
      phone.device,
      invite.code.replace(link.endpoint, "8.8.8.8:23456"),
      101,
    ) ||
    invite.accept("wrong", 101) ||
    !invite.accept(invite.pin, 101) ||
    invite.accept(invite.pin, 102)
  )
    throw new Error("device link");
  const limited = deviceInvitation(core, link.endpoint, 100);
  for (let i = 0; i < 5; i++) limited.accept("wrong", 101);
  if (!limited.exhausted() || limited.accept(limited.pin, 102))
    throw new Error("attempt limit");
  const invitation = coreInvitation(core, link);
  const scanned = readCoreInvitation(phone, invitation, 101);
  if (
    !scanned ||
    scanned.secret !== link.secret ||
    readCoreInvitation(phone, invitation, 690) ||
    readCoreInvitation(core, invitation, 101) ||
    readCoreInvitation({ ...phone, app: "other" }, invitation, 101) ||
    readCoreInvitation({ ...phone, privateKey: [4] }, invitation, 101)
  )
    throw new Error("invitation");
  const saved = sealCoreChoice(phone, "selected");
  if (
    openCoreChoice(phone, saved) !== "selected" ||
    openCoreChoice(core, saved)
  )
    throw new Error("local choice");
  const a = coreChallenge(),
    b = coreChallenge();
  const h = coreFrames(link, true, a, b),
    p = coreFrames(scanned, false, a, b);
  const one = h.send([1]),
    two = h.send([2]);
  if (
    h.receive(one) ||
    p.receive(two) ||
    p.receive(one)?.[0] !== 1 ||
    p.receive(one) ||
    p.receive(two)?.[0] !== 2 ||
    coreFrames(link, false, a, coreChallenge()).receive(one)
  )
    throw new Error("order or replay");
  const data = Array.from({ length: 49152 }, (_, i) => i % 256);
  const frame = p.send(data);
  if (h.receive(frame.slice(1)) || h.receive(frame)?.[49151] !== 255)
    throw new Error("payload");
  print(
    "PASS private Core invite, account, app and device binding, expiry, replay and transfer",
  );
}
