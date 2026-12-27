// テスト用の集計レポートを組み立てる（IP は文書用のアドレス、ドメインは example）
export function reportXml({ ns = true, org = 'mail.example', id = 'r1', begin = 1798329600, domain = 'example.jp', p = 'none', extraPol = '', records = [] } = {}) {
  const rec = records.map((r) => `
  <record>
    <row><source_ip>${r.ip}</source_ip><count>${r.count}</count>
      <policy_evaluated><disposition>${r.disp || 'none'}</disposition><dkim>${r.dkim}</dkim><spf>${r.spf}</spf>${r.reason ? `<reason><type>${r.reason}</type></reason>` : ''}</policy_evaluated></row>
    <identifiers><header_from>${r.from || domain}</header_from>${r.env ? `<envelope_from>${r.env}</envelope_from>` : ''}</identifiers>
    <auth_results>${(r.authDkim || []).map((d) => `<dkim><domain>${d[0]}</domain><selector>s1</selector><result>${d[1]}</result></dkim>`).join('')}${(r.authSpf || []).map((s) => `<spf><domain>${s[0]}</domain><scope>mfrom</scope><result>${s[1]}</result></spf>`).join('')}</auth_results>
  </record>`).join('')
  return `<?xml version="1.0" encoding="UTF-8"?>
<feedback${ns ? ' xmlns="urn:ietf:params:xml:ns:dmarc-2.0"' : ''}>
  ${ns ? '<version>1.0</version>' : ''}
  <report_metadata><org_name>${org}</org_name><email>noreply@${org}</email><report_id>${id}</report_id>
    <date_range><begin>${begin}</begin><end>${begin + 86400}</end></date_range></report_metadata>
  <policy_published><domain>${domain}</domain><p>${p}</p>${extraPol}</policy_published>${rec}
</feedback>`
}

// File の代わり（name・size・arrayBuffer）
export const fakeFile = (name, bytes) => ({ name, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) })
