// tests/VerificationContract.test.ts
import { describe, expect, it, vi, beforeEach } from "vitest";

// Interfaces for type safety
interface ClarityResponse<T> {
  ok: boolean;
  value: T | number; // number for error codes
}

interface TrailStep {
  actor: string;
  action: string;
  timestamp: number;
  locationHash: string;
  metadata: string;
}

interface AuditTrail {
  itemId: string;
  donationId: number | null;
  trailSteps: TrailStep[];
  verified: boolean;
  diversionFlags: string[];
  expiry: number;
}

interface ItemVerification {
  status: string;
  lastVerified: number;
  verifier: string;
  integrityHash: string;
}

interface DonationVerification {
  totalItems: number;
  verifiedItems: number;
  donor: string;
  recipientCamp: string;
  status: string;
}

interface AccessLog {
  accessor: string;
  queriedId: string;
  timestamp: number;
  purpose: string;
}

interface ContractState {
  paused: boolean;
  admin: string;
  auditCounter: number;
  auditTrails: Map<number, AuditTrail>;
  itemVerifications: Map<string, ItemVerification>;
  donationVerifications: Map<number, DonationVerification>;
  accessLogs: Map<number, AccessLog>;
}

// Mock traits (simplified)
class MockSupplyItemTrait {
  getItemDetails(itemId: string): ClarityResponse<{ type: string; quantity: number; batchNumber: string; expiration: number | null }> {
    return { ok: true, value: { type: "food", quantity: 100, batchNumber: "B123", expiration: null } };
  }
}

class MockLogisticsTrait {
  getLogisticsLogs(itemId: string): ClarityResponse<Array<{ from: string; to: string; timestamp: number; status: string }>> {
    return { ok: true, value: [
      { from: "donor", to: "logistics", timestamp: 1000, status: "shipped" },
      { from: "logistics", to: "camp", timestamp: 2000, status: "received" }
    ] };
  }
}

class MockDistributionTrait {
  getDistributionRecord(itemId: string): ClarityResponse<{ recipientHash: string; quantity: number; timestamp: number; proof: string }> {
    return { ok: true, value: { recipientHash: "hash123", quantity: 100, timestamp: 3000, proof: "proof" } };
  }
}

class MockAuditTrait {
  logEvent(itemId: string, actor: string, action: string, hash: string, metadata: string): ClarityResponse<boolean> {
    return { ok: true, value: true };
  }
}

class MockDonationTrait {
  getDonationDetails(donationId: number): ClarityResponse<{ donor: string; amount: number; items: string[] }> {
    return { ok: true, value: { donor: "donor", amount: 1000, items: ["item1", "item2"] } };
  }
}

// Mock contract implementation
class VerificationContractMock {
  private state: ContractState = {
    paused: false,
    admin: "deployer",
    auditCounter: 0,
    auditTrails: new Map(),
    itemVerifications: new Map(),
    donationVerifications: new Map(),
    accessLogs: new Map(),
  };

  private ERR_UNAUTHORIZED = 100;
  private ERR_INVALID_ITEM = 101;
  private ERR_INVALID_DONATION = 102;
  private ERR_NO_TRAIL = 103;
  private ERR_PAUSED = 104;
  private ERR_INVALID_TIMESTAMP = 105;
  private ERR_INVALID_HASH = 106;
  private ERR_EXPIRED_TRAIL = 107;
  private ERR_INVALID_RECIPIENT = 108;
  private ERR_DIVERSION_DETECTED = 109;
  private ERR_INVALID_PARAM = 110;
  private MAX_AUDIT_TRAIL_LENGTH = 50;
  private AUDIT_EXPIRY_BLOCKS = 1440;

  private currentBlockHeight = 10000; // Mock block height

  // Simulate block height for testing
  setMockBlockHeight(height: number) {
    this.currentBlockHeight = height;
  }

  private isAdmin(caller: string): boolean {
    return caller === this.state.admin;
  }

  private computeIntegrityHash(trail: TrailStep[]): string {
    // Simplified hash simulation
    return trail.map(step => `${step.actor}-${step.timestamp}`).join("-");
  }

  private checkDiversion(trail: TrailStep[]): { flags: string[] } {
    const flags: string[] = [];
    let prevTs = 0;
    for (const step of trail) {
      if (prevTs > step.timestamp) {
        flags.push("timestamp-reversal");
      }
      prevTs = step.timestamp;
    }
    return { flags };
  }

  private logisticsToTrail(log: { from: string; to: string; timestamp: number; status: string }): TrailStep {
    return {
      actor: log.from,
      action: log.status,
      timestamp: log.timestamp,
      locationHash: log.to,
      metadata: "",
    };
  }

  pauseContract(caller: string): ClarityResponse<boolean> {
    if (!this.isAdmin(caller)) {
      return { ok: false, value: this.ERR_UNAUTHORIZED };
    }
    this.state.paused = true;
    return { ok: true, value: true };
  }

  unpauseContract(caller: string): ClarityResponse<boolean> {
    if (!this.isAdmin(caller)) {
      return { ok: false, value: this.ERR_UNAUTHORIZED };
    }
    this.state.paused = false;
    return { ok: true, value: true };
  }

  setAdmin(caller: string, newAdmin: string): ClarityResponse<boolean> {
    if (!this.isAdmin(caller)) {
      return { ok: false, value: this.ERR_UNAUTHORIZED };
    }
    this.state.admin = newAdmin;
    return { ok: true, value: true };
  }

  verifyItemChain(
    caller: string,
    itemId: string,
    supplyTrait: MockSupplyItemTrait,
    logisticsTrait: MockLogisticsTrait,
    distributionTrait: MockDistributionTrait,
    auditTrait: MockAuditTrait
  ): ClarityResponse<boolean> {
    if (this.state.paused) {
      return { ok: false, value: this.ERR_PAUSED };
    }
    const itemDetails = supplyTrait.getItemDetails(itemId);
    if (!itemDetails.ok) return { ok: false, value: this.ERR_INVALID_ITEM };

    const logs = logisticsTrait.getLogisticsLogs(itemId);
    if (!logs.ok) return { ok: false, value: this.ERR_NO_TRAIL };

    const distribution = distributionTrait.getDistributionRecord(itemId);
    if (!distribution.ok) return { ok: false, value: this.ERR_INVALID_RECIPIENT };

    const trail = logs.value.map(this.logisticsToTrail);
    if (trail.length === 0) return { ok: false, value: this.ERR_NO_TRAIL };

    const checkResult = this.checkDiversion(trail);
    const integrityHash = this.computeIntegrityHash(trail);
    const auditId = this.state.auditCounter;

    const logEvent = auditTrait.logEvent(itemId, caller, "verify-item", "hash", "Item chain verification");
    if (!logEvent.ok) return { ok: false, value: this.ERR_INVALID_PARAM };

    this.state.auditTrails.set(auditId, {
      itemId,
      donationId: null,
      trailSteps: trail,
      verified: checkResult.flags.length === 0,
      diversionFlags: checkResult.flags,
      expiry: this.currentBlockHeight + this.AUDIT_EXPIRY_BLOCKS,
    });

    this.state.itemVerifications.set(itemId, {
      status: checkResult.flags.length === 0 ? "verified" : "flagged",
      lastVerified: this.currentBlockHeight,
      verifier: caller,
      integrityHash,
    });

    this.state.auditCounter += 1;

    return checkResult.flags.length === 0
      ? { ok: true, value: true }
      : { ok: false, value: this.ERR_DIVERSION_DETECTED };
  }

  verifyDonation(
    caller: string,
    donationId: number,
    donationTrait: MockDonationTrait,
    supplyTrait: MockSupplyItemTrait
  ): ClarityResponse<boolean> {
    if (this.state.paused) {
      return { ok: false, value: this.ERR_PAUSED };
    }
    const donationDetails = donationTrait.getDonationDetails(donationId);
    if (!donationDetails.ok) return { ok: false, value: this.ERR_INVALID_DONATION };

    const items = donationDetails.value.items;
    let verifiedCount = 0;
    for (const itemId of items) {
      const verification = this.state.itemVerifications.get(itemId);
      if (verification && verification.status === "verified") {
        verifiedCount += 1;
      }
    }

    this.state.donationVerifications.set(donationId, {
      totalItems: items.length,
      verifiedItems: verifiedCount,
      donor: donationDetails.value.donor,
      recipientCamp: "default-camp",
      status: verifiedCount === items.length ? "fully-verified" : "partial",
    });

    return { ok: true, value: verifiedCount > 0 };
  }

  getAuditTrail(auditId: number): ClarityResponse<AuditTrail | number> {
    const trail = this.state.auditTrails.get(auditId);
    if (!trail) return { ok: false, value: this.ERR_NO_TRAIL };
    if (this.currentBlockHeight >= trail.expiry) return { ok: false, value: this.ERR_EXPIRED_TRAIL };
    return { ok: true, value: trail };
  }

  logAccess(caller: string, queriedId: string, purpose: string): ClarityResponse<boolean> {
    const logId = this.state.auditCounter;
    this.state.accessLogs.set(logId, {
      accessor: caller,
      queriedId,
      timestamp: this.currentBlockHeight,
      purpose,
    });
    this.state.auditCounter += 1;
    return { ok: true, value: true };
  }

  getItemVerification(itemId: string): ClarityResponse<ItemVerification | null> {
    return { ok: true, value: this.state.itemVerifications.get(itemId) ?? null };
  }

  getDonationVerification(donationId: number): ClarityResponse<DonationVerification | null> {
    return { ok: true, value: this.state.donationVerifications.get(donationId) ?? null };
  }

  isContractPaused(): ClarityResponse<boolean> {
    return { ok: true, value: this.state.paused };
  }

  getAdmin(): ClarityResponse<string> {
    return { ok: true, value: this.state.admin };
  }

  getAuditCount(): ClarityResponse<number> {
    return { ok: true, value: this.state.auditCounter };
  }

  batchVerifyItems(
    caller: string,
    itemIds: string[],
    supplyTrait: MockSupplyItemTrait,
    logisticsTrait: MockLogisticsTrait,
    distributionTrait: MockDistributionTrait,
    auditTrait: MockAuditTrait
  ): ClarityResponse<number> {
    let count = 0;
    for (const itemId of itemIds) {
      const result = this.verifyItemChain(caller, itemId, supplyTrait, logisticsTrait, distributionTrait, auditTrait);
      if (result.ok) count += 1;
    }
    return { ok: true, value: count };
  }

  checkIntegrity(itemId: string, expectedHash: string): ClarityResponse<boolean> {
    const verification = this.state.itemVerifications.get(itemId);
    if (!verification) return { ok: false, value: this.ERR_INVALID_ITEM };
    return verification.integrityHash === expectedHash
      ? { ok: true, value: true }
      : { ok: false, value: this.ERR_INVALID_HASH };
  }

  purgeExpiredAudits(caller: string, auditIds: number[]): ClarityResponse<number> {
    if (!this.isAdmin(caller)) {
      return { ok: false, value: this.ERR_UNAUTHORIZED };
    }
    let count = 0;
    for (const auditId of auditIds) {
      const trail = this.state.auditTrails.get(auditId);
      if (trail && this.currentBlockHeight > trail.expiry) {
        this.state.auditTrails.delete(auditId);
        count += 1;
      }
    }
    return { ok: true, value: count };
  }
}

// Test setup
const accounts = {
  deployer: "deployer",
  verifier: "verifier",
  user: "user",
};

describe("VerificationContract", () => {
  let contract: VerificationContractMock;
  let supplyTrait: MockSupplyItemTrait;
  let logisticsTrait: MockLogisticsTrait;
  let distributionTrait: MockDistributionTrait;
  let auditTrait: MockAuditTrait;
  let donationTrait: MockDonationTrait;

  beforeEach(() => {
    contract = new VerificationContractMock();
    supplyTrait = new MockSupplyItemTrait();
    logisticsTrait = new MockLogisticsTrait();
    distributionTrait = new MockDistributionTrait();
    auditTrait = new MockAuditTrait();
    donationTrait = new MockDonationTrait();
    vi.resetAllMocks();
  });

  it("should allow admin to pause and unpause contract", () => {
    let result = contract.pauseContract(accounts.deployer);
    expect(result).toEqual({ ok: true, value: true });
    expect(contract.isContractPaused()).toEqual({ ok: true, value: true });

    result = contract.verifyItemChain(
      accounts.verifier,
      "item1",
      supplyTrait,
      logisticsTrait,
      distributionTrait,
      auditTrait
    );
    expect(result).toEqual({ ok: false, value: 104 });

    result = contract.unpauseContract(accounts.deployer);
    expect(result).toEqual({ ok: true, value: true });
    expect(contract.isContractPaused()).toEqual({ ok: true, value: false });
  });

  it("should prevent non-admin from pausing", () => {
    const result = contract.pauseContract(accounts.user);
    expect(result).toEqual({ ok: false, value: 100 });
  });

  it("should verify item chain successfully", () => {
    const result = contract.verifyItemChain(
      accounts.verifier,
      "item1",
      supplyTrait,
      logisticsTrait,
      distributionTrait,
      auditTrait
    );
    expect(result).toEqual({ ok: true, value: true });

    const itemVerification = contract.getItemVerification("item1");
    expect(itemVerification).toEqual({
      ok: true,
      value: expect.objectContaining({ status: "verified" }),
    });

    const auditTrail = contract.getAuditTrail(0);
    expect(auditTrail).toEqual({
      ok: true,
      value: expect.objectContaining({ verified: true, diversionFlags: [] }),
    });
  });

  it("should detect diversion in item chain", () => {
    // Mock reversed timestamps
    vi.spyOn(logisticsTrait, "getLogisticsLogs").mockReturnValueOnce({
      ok: true,
      value: [
        { from: "donor", to: "logistics", timestamp: 2000, status: "shipped" },
        { from: "logistics", to: "camp", timestamp: 1000, status: "received" },
      ],
    });

    const result = contract.verifyItemChain(
      accounts.verifier,
      "item1",
      supplyTrait,
      logisticsTrait,
      distributionTrait,
      auditTrait
    );
    expect(result).toEqual({ ok: false, value: 109 });

    const auditTrail = contract.getAuditTrail(0);
    expect(auditTrail).toEqual({
      ok: true,
      value: expect.objectContaining({ diversionFlags: ["timestamp-reversal"] }),
    });
  });

  it("should verify donation successfully", () => {
    // Pre-verify items
    contract.verifyItemChain(accounts.verifier, "item1", supplyTrait, logisticsTrait, distributionTrait, auditTrait);
    contract.verifyItemChain(accounts.verifier, "item2", supplyTrait, logisticsTrait, distributionTrait, auditTrait);

    const result = contract.verifyDonation(
      accounts.verifier,
      1,
      donationTrait,
      supplyTrait
    );
    expect(result).toEqual({ ok: true, value: true });

    const donationVerification = contract.getDonationVerification(1);
    expect(donationVerification).toEqual({
      ok: true,
      value: expect.objectContaining({ status: "fully-verified", verifiedItems: 2 }),
    });
  });

  it("should handle partial donation verification", () => {
    contract.verifyItemChain(accounts.verifier, "item1", supplyTrait, logisticsTrait, distributionTrait, auditTrait);

    const result = contract.verifyDonation(
      accounts.verifier,
      1,
      donationTrait,
      supplyTrait
    );
    expect(result).toEqual({ ok: true, value: true });

    const donationVerification = contract.getDonationVerification(1);
    expect(donationVerification).toEqual({
      ok: true,
      value: expect.objectContaining({ status: "partial", verifiedItems: 1 }),
    });
  });

  it("should log access correctly", () => {
    const result = contract.logAccess(accounts.user, "queried1", "audit purpose");
    expect(result).toEqual({ ok: true, value: true });
    expect(contract.getAuditCount()).toEqual({ ok: true, value: 1 });
  });

  it("should batch verify items", () => {
    const result = contract.batchVerifyItems(
      accounts.verifier,
      ["item1", "item2"],
      supplyTrait,
      logisticsTrait,
      distributionTrait,
      auditTrait
    );
    expect(result).toEqual({ ok: true, value: 2 });
    expect(contract.getAuditCount()).toEqual({ ok: true, value: 2 });
  });

  it("should check integrity hash", () => {
    contract.verifyItemChain(accounts.verifier, "item1", supplyTrait, logisticsTrait, distributionTrait, auditTrait);
    const itemVerification = contract.getItemVerification("item1").value as ItemVerification;

    let result = contract.checkIntegrity("item1", itemVerification.integrityHash);
    expect(result).toEqual({ ok: true, value: true });

    result = contract.checkIntegrity("item1", "wronghash");
    expect(result).toEqual({ ok: false, value: 106 });
  });

  it("should purge expired audits", () => {
    contract.verifyItemChain(accounts.verifier, "item1", supplyTrait, logisticsTrait, distributionTrait, auditTrait);
    contract.setMockBlockHeight(20000); // Advance block height

    const result = contract.purgeExpiredAudits(accounts.deployer, [0]);
    expect(result).toEqual({ ok: true, value: 1 });

    const auditTrail = contract.getAuditTrail(0);
    expect(auditTrail).toEqual({ ok: false, value: 103 });
  });

  it("should prevent non-admin from purging", () => {
    const result = contract.purgeExpiredAudits(accounts.user, [0]);
    expect(result).toEqual({ ok: false, value: 100 });
  });
});