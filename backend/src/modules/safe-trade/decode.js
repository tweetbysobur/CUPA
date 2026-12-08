// Decodes a pasted EVM transaction request (to, value, data). Only a fixed set of
// well-known functions is decoded, by exact selector and exact length. Anything
// else is reported as not decoded; CUPA never guesses what unknown calldata does.
const ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
const UNLIMITED = 2n ** 255n;

export class DecodeError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

const word = (hex, i) => hex.slice(i * 64, (i + 1) * 64);
const asAddress = (w) => (/^0{24}[0-9a-f]{40}$/.test(w) ? `0x${w.slice(24)}` : null);
const asUint = (w) => BigInt(`0x${w}`);

const FUNCTIONS = {
  '095ea7b3': { name: 'approve', signature: 'approve(address spender, uint256 amount)', args: [['spender', 'address'], ['amount', 'uint']] },
  '39509351': { name: 'increaseAllowance', signature: 'increaseAllowance(address spender, uint256 addedValue)', args: [['spender', 'address'], ['amount', 'uint']] },
  a9059cbb: { name: 'transfer', signature: 'transfer(address to, uint256 amount)', args: [['recipient', 'address'], ['amount', 'uint']] },
  '23b872dd': { name: 'transferFrom', signature: 'transferFrom(address from, address to, uint256 amount)', args: [['from', 'address'], ['recipient', 'address'], ['amount', 'uint']] },
  a22cb465: { name: 'setApprovalForAll', signature: 'setApprovalForAll(address operator, bool approved)', args: [['operator', 'address'], ['approved', 'bool']] },
};

export function parseValue(value) {
  if (value === undefined || value === null || value === '') return 0n;
  if (typeof value !== 'string') throw new DecodeError('value', 'value must be a string in wei (decimal or 0x hex).');
  if (/^0x[0-9a-fA-F]+$/.test(value)) return BigInt(value);
  if (/^(0|[1-9][0-9]{0,77})$/.test(value)) return BigInt(value);
  throw new DecodeError('value', 'value must be a whole number of wei, in decimal or 0x hex.');
}

export function decodeTransaction({ to, value, data }) {
  if (typeof to !== 'string' || !ADDR_RE.test(to)) throw new DecodeError('to', 'to must be a 0x address with 40 hex digits.');
  const d = data === undefined || data === null || data === '' ? '0x' : data;
  if (typeof d !== 'string' || !/^0x([0-9a-fA-F]{2})*$/.test(d) || d.length > 2 + 2 * 100000) throw new DecodeError('data', 'data must be 0x followed by an even number of hex digits.');
  const wei = parseValue(value);
  const hex = d.slice(2).toLowerCase();
  const base = { to: to.toLowerCase(), valueWei: wei.toString(), dataLength: hex.length / 2 };
  if (hex.length === 0) return { ...base, kind: 'native_transfer', function: null, args: {}, facts: wei > 0n ? ['Sends the network\'s native coin to the target address.'] : ['Sends no coin and calls no function.'] };
  const selector = hex.slice(0, 8);
  const fn = FUNCTIONS[selector];
  const body = hex.slice(8);
  if (!fn || body.length !== fn.args.length * 64) {
    return { ...base, kind: 'unknown_call', selector: `0x${selector}`, function: null, args: {}, facts: ['Calls a function CUPA does not decode. Its effect is not known.'] };
  }
  const args = {};
  for (const [i, [nameArg, type]] of fn.args.entries()) {
    const w = word(body, i);
    if (type === 'address') {
      const a = asAddress(w);
      if (!a) return { ...base, kind: 'unknown_call', selector: `0x${selector}`, function: null, args: {}, facts: ['The call has a malformed address argument and was not decoded.'] };
      args[nameArg] = a;
    } else if (type === 'bool') {
      const n = asUint(w);
      if (n > 1n) return { ...base, kind: 'unknown_call', selector: `0x${selector}`, function: null, args: {}, facts: ['The call has a malformed boolean argument and was not decoded.'] };
      args[nameArg] = n === 1n;
    } else {
      args[nameArg] = asUint(w).toString();
    }
  }
  const facts = [];
  if (fn.name === 'approve' || fn.name === 'increaseAllowance') {
    const n = BigInt(args.amount);
    args.unlimited = n >= UNLIMITED;
    facts.push(n === 0n && fn.name === 'approve' ? 'Sets the spender\'s allowance for this token to zero (a revocation).' : args.unlimited ? 'Lets the spender move an unlimited amount of this token from the sending wallet.' : 'Lets the spender move up to this amount of this token from the sending wallet.');
  }
  if (fn.name === 'setApprovalForAll') facts.push(args.approved ? 'Lets the operator move every token of this collection from the sending wallet.' : 'Removes the operator\'s permission over this collection.');
  if (fn.name === 'transfer') facts.push('Sends this token from the sending wallet to the recipient.');
  if (fn.name === 'transferFrom') facts.push('Moves this token from one address to another, using an existing allowance.');
  if (wei > 0n) facts.push('Also sends native coin with the call.');
  return { ...base, kind: 'call', selector: `0x${selector}`, function: { name: fn.name, signature: fn.signature }, args, facts };
}
