import type { NetworkInterfaceInfo } from "node:os";
import { join } from "node:path";
import { CONNECTION_PORT } from "@shared/connection";
import { parsePairingLink, splitDialAddress } from "@shared/devices";
import { MCP_OWN_APP_PORT } from "@shared/integrations";
import { COPY_LINK_PORT } from "@shared/standbyPeers";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { DevicePairing } from "./pairing";

/**
 * Encephalon's conversion, A14 (docs/encephalon/4-conversion-and-interface.md):
 * Encephalon and the official Infinitary run on one computer, so Encephalon
 * listens for other computers on a port Infinitary never takes. On a shared
 * port the second app to start cannot listen, and a computer that dials
 * Encephalon reaches Infinitary, whose key it refuses.
 */

/** Where the official Infinitary's connection listens, on loopback and every private address. */
const INFINITARY_CONNECTION_PORT = 47_623;

/** The port the official Infinitary's standby copies ask for first, to listen for each other. */
const INFINITARY_COPY_LINK_PORT = 47_624;

const iface = (address: string): NetworkInterfaceInfo =>
  ({
    address,
    netmask: "255.255.255.0",
    family: "IPv4",
    mac: "00:00:00:00:00:00",
    internal: false,
    cidr: `${address}/24`,
  }) as NetworkInterfaceInfo;

describe("Encephalon's connection keeps off the official Infinitary's port", () => {
  const made: DevicePairing[] = [];
  afterEach(() => {
    for (const pairing of made.splice(0)) pairing.dispose();
  });

  it("asks for a port of its own, apart from every other fixed port of either app", () => {
    expect([
      INFINITARY_CONNECTION_PORT,
      INFINITARY_COPY_LINK_PORT,
      COPY_LINK_PORT,
      MCP_OWN_APP_PORT,
    ]).not.toContain(CONNECTION_PORT);
  });

  it("sends a joining computer to that port at every address a link names", () => {
    const pairing = new DevicePairing({
      dir: join(scratchDir("encephalon-own-port-"), "devices"),
      interfaces: () => ({ en0: [iface("192.168.1.20")], utun4: [iface("100.101.7.3")] }),
    });
    made.push(pairing);
    const link = parsePairingLink(pairing.invite({ kind: "work" }).link);
    const ports = [link.at, ...(link.also ?? [])].map((at) => splitDialAddress(at)?.port);
    // Typed, not read from the constant: a firewall line a person already ran names this port.
    expect(ports).toEqual([47_723, 47_723]);
  });
});

/**
 * Encephalon's conversion, A15: a computer may keep a standby copy for both
 * apps. On one port the second copy to start listens at a port the system
 * picks, new at each start, which a firewall rule written for the fixed port
 * keeps out.
 */
describe("Encephalon's standby copies keep off the official Infinitary's copy link port", () => {
  it("asks first for a port of its own, apart from every other fixed port of either app", () => {
    // Typed, not read from the constant: a firewall rule a person writes for a copy names this port.
    expect(COPY_LINK_PORT).toBe(47_724);
    expect([
      INFINITARY_CONNECTION_PORT,
      INFINITARY_COPY_LINK_PORT,
      CONNECTION_PORT,
      MCP_OWN_APP_PORT,
    ]).not.toContain(COPY_LINK_PORT);
  });
});
