import { shallowReactive, shallowRef } from 'vue';
import { isAnalysisAccountCurrent } from './socialAnalysisSession';
import {
    analysisActionTools,
    validateAnalysisTool
} from './socialAnalysisTools';

const maxAge = 2 * 60_000;
const pending = shallowRef(null);
const receipts = shallowReactive(new Map());
let expiry;

function setStatus(proposal, status, details = {}, room = null) {
    const counts = {};
    for (const key of ['succeeded', 'failed']) {
        if (Number.isSafeInteger(details[key])) counts[key] = details[key];
    }
    proposal.result = { id: proposal.id, status, ...counts };
    proposal.view.value = { ...proposal.view.value, status, ...counts, room };
}

function finish(proposal, status, details, room) {
    setStatus(proposal, status, details, room);
    if (pending.value === proposal) {
        clearTimeout(expiry);
        pending.value = null;
    }
}

export function getAnalysisActionView(id) {
    const receipt = receipts.get(id);
    return receipt && isAnalysisAccountCurrent(receipt.account)
        ? receipt.view.value
        : null;
}

export function cancelAnalysisActions(owner) {
    const proposal = pending.value;
    for (const [id, receipt] of receipts) {
        if (receipt.owner !== owner) continue;
        receipt.revoked = true;
        receipts.delete(id);
    }
    if (proposal && proposal.owner === owner && !proposal.running)
        finish(proposal, 'cancelled');
}

export function declineAnalysisAction(proposal) {
    if (pending.value === proposal && !proposal.running)
        finish(proposal, 'cancelled');
}

export async function approveAnalysisAction(proposal, selected) {
    if (!proposal || pending.value !== proposal || proposal.running) return;
    if (
        Date.now() >= proposal.expiry ||
        !isAnalysisAccountCurrent(proposal.account)
    ) {
        finish(proposal, 'expired');
        return proposal.result;
    }
    const targets =
        proposal.plan.targets?.filter((target) => selected.has(target.id)) ??
        [];
    if (proposal.plan.targets && !targets.length) return;
    proposal.running = true;
    setStatus(proposal, 'applying');
    pending.value = { ...proposal };
    const running = pending.value;
    try {
        const result = await proposal.plan.execute(
            targets,
            () =>
                !proposal.revoked && isAnalysisAccountCurrent(proposal.account)
        );
        finish(proposal, result.status, result.details, result.room);
    } catch {
        finish(proposal, 'failed');
    } finally {
        if (pending.value === running) {
            clearTimeout(expiry);
            pending.value = null;
        }
    }
    return proposal.result;
}

export const pendingAnalysisAction = pending;

export async function requestAnalysisAction(name, args, context) {
    const tool = analysisActionTools.find((entry) => entry.name === name);
    if (!tool || !validateAnalysisTool(tool, args))
        return { error: 'invalid_tool_arguments' };
    const { account, owner, signal, source } = context;
    const available = () =>
        !signal.aborted && isAnalysisAccountCurrent(account);
    if (!available()) return { error: 'account_changed' };
    if (name === 'check_action_status') {
        const receipt = receipts.get(args.id);
        return receipt?.owner === owner
            ? receipt.result
            : { error: 'unknown_action' };
    }
    if (pending.value) return { error: 'confirmation_already_open' };
    try {
        const { prepareAnalysisAction } =
            await import('./socialAnalysisActionPlans');
        if (!available()) return { error: 'account_changed' };
        const plan = await prepareAnalysisAction(name, args, context);
        if (!available()) return { error: 'account_changed' };
        if (plan.error) return { error: plan.error };
        if (pending.value) return { error: 'confirmation_already_open' };
        const id = crypto.randomUUID();
        const proposal = {
            id,
            account,
            owner,
            source,
            name,
            plan,
            expiry: Date.now() + maxAge,
            view: shallowRef({
                name,
                label: plan.label,
                access: plan.access,
                region: plan.region,
                status: 'pending'
            }),
            result: {
                id,
                status: 'pending',
                ...(plan.targets && { candidates: plan.targets.length })
            }
        };
        receipts.set(id, proposal);
        while (receipts.size > 24)
            receipts.delete(receipts.keys().next().value);
        pending.value = proposal;
        expiry = setTimeout(() => {
            if (pending.value === proposal) finish(proposal, 'expired');
        }, maxAge);
        return proposal.result;
    } catch {
        return { error: 'action_unavailable' };
    }
}
