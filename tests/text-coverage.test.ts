import assert from 'node:assert/strict';
import { test } from 'node:test';
import { corpus } from '../eval/corpus.ts';
import { protect, redact } from '../packages/core/index.ts';

const localized = [
  ['Spanish', 'ID de cliente', 'fecha de nacimiento', '48372651'],
  ['French', 'identifiant client', 'date de naissance', '48372651'],
  ['German', 'Kundennummer', 'Geburtsdatum', '48372651'],
  ['Portuguese', 'ID do cliente', 'data de nascimento', '48372651'],
  ['Hindi', 'ग्राहक आईडी', 'जन्म तिथि', '४८३७२६५१'],
  ['Arabic', 'معرّف العميل', 'تاريخ الميلاد', '٤٨٣٧٢٦٥١'],
  ['Chinese', '客户编号', '出生日期', '４８３７２６５１'],
  ['Japanese', '顧客番号', '生年月日', '４８３７２６５１'],
  ['Korean', '고객 번호', '생년월일', '48372651'],
] as const;

for (const [language, customerLabel, birthLabel, id] of localized) {
  test(language + ' labels preserve unrelated text across separators and line endings', () => {
    for (const separator of [': ', ' = ', '：', ':\n', ':\r\n']) {
      const prefix = '🧪 ' + customerLabel + separator;
      const birth = birthLabel + separator;
      const input = prefix + id + '\n' + birth + '1994-02-16\nRefund: $48';
      const result = protect(input);
      assert.equal(result.status, 'ok', language);
      if (result.status !== 'ok') continue;
      assert.deepEqual(result.findings.map(item => [item.type, input.slice(item.start, item.end)]), [
        ['customer_id', id], ['date_of_birth', '1994-02-16'],
      ]);
      const visible = result.sanitizedText.replace(/\[PV_CUSTOMER_ID_[^\]]+\]/, '<id>').replace(/\[PV_DATE_OF_BIRTH_[^\]]+\]/, '<date>');
      assert.equal(visible, prefix + '<id>\n' + birth + '<date>\nRefund: $48');
    }
    const benign = customerLabel + ' / ' + birthLabel + ' / ORD-48372651 / $48';
    assert.deepEqual(protect(benign), { status: 'ok', findings: [], sanitizedText: benign });
  });
}

test('labeled numbers normalize decimal scripts without changing original UTF-16 spans', () => {
  // Includes Bengali, Thai, Tamil, Myanmar, Persian, and several scripts outside the initial scanner.
  for (const zero of '٠۰०০੦૦௦౦೦൦๐໐၀០０') {
    const number = '48372651'.replace(/\d/g, digit => String.fromCharCode(zero.charCodeAt(0) + Number(digit)));
    const original = '🧪 Cusotmer  ID:\r\n' + number + '\nRefund: $48.';
    const result = protect(original);
    assert.equal(result.status, 'ok');
    assert.equal(result.findings.length, 1);
    const [finding] = result.findings;
    assert.equal(original.slice(finding.start, finding.end), number);
    if (result.status === 'ok') assert.match(result.sanitizedText, /\nRefund: \$48\.$/);
  }
});

test('known password typos block literal secrets and preserve placeholders and references', () => {
  for (const label of ['pasword', 'passwrod', 'passowrd', 'PASSWORD']) {
    for (const input of [label + ': fixture-secret', 'APP_' + label + '="fixture-secret"', label + ': "fixture two words"']) {
      const guarded = protect(input);
      assert.equal(guarded.status, 'blocked');
      const redacted = redact(input);
      assert.equal(redacted.status, 'ok');
      if (redacted.status === 'ok') assert.doesNotMatch(redacted.sanitizedText, /fixture/);
    }
    for (const value of ['YOUR_PASSWORD', 'process.env.PASSWORD', 'os.getenv("PASSWORD")']) {
      const input = label + ' = ' + value;
      assert.deepEqual(protect(input), { status: 'ok', findings: [], sanitizedText: input });
    }
  }
});

test('dotenv redacts synthetic values across BOM, line endings, shell exports, and quoting', () => {
  for (const bom of ['', '\uFEFF']) {
    for (const newline of ['\n', '\r\n']) {
      for (const prefix of ['', 'export ', '12 | export ']) {
        for (const value of ['fixture-value # comment', '"fixture # literal"', "'fixture value'", '"fixture-first' + newline + 'fixture-second"']) {
          const input = bom + prefix + 'CUSTOM_SETTING = ' + value + newline + 'EMPTY=' + newline + '# keep this comment';
          const result = redact(input, { dotenv: true });
          assert.equal(result.status, 'ok');
          if (result.status === 'ok') assert.equal(result.sanitizedText, bom + prefix +
            'CUSTOM_SETTING = [PV_REDACTED]' + newline + 'EMPTY=' + newline + '# keep this comment');
        }
      }
    }
  }
});

const sourceForms = [
  ['JavaScript', 'process.env.CUSTOM = "%%";'],
  ['TypeScript', 'const apiKey: string = "%%";'],
  ['Python', 'os.environ["CUSTOM"] = "%%"'],
  ['Go', 'os.Setenv("CUSTOM", "%%")'],
  ['Kotlin', 'val apiKey = "%%"'],
  ['Java', 'System.setProperty("CUSTOM", "%%");'],
  ['C', 'setenv("CUSTOM", "%%", 1);'],
  ['C#', 'Environment.SetEnvironmentVariable("CUSTOM", "%%");'],
  ['Rust', 'std::env::set_var("CUSTOM", "%%");'],
  ['Ruby', 'ENV["CUSTOM"] = "%%"'],
  ['PHP', '"client_secret" => "%%",'],
  ['PowerShell', '$env:CUSTOM = "%%"'],
  ['Dockerfile', 'ENV CUSTOM="%%"'],
  ['YAML', 'client_secret: "%%"'],
  ['TOML', 'client_secret = "%%"'],
  ['INI', 'client_secret = "%%"'],
  ['Java properties', 'client_secret=%%'],
  ['JSON', '{"client_secret":"%%","port":8080}'],
] as const;

for (const [language, form] of sourceForms) {
  test(language + ' supported credential syntax redacts the value', () => {
    for (const value of ['fixture-secret', 'fixture with spaces', 'fixture-é-秘密']) {
      const input = form.replace('%%', value);
      const result = redact(input);
      assert.equal(result.status, 'ok');
      if (result.status === 'ok') {
        assert.doesNotMatch(result.sanitizedText, /fixture/);
        assert.match(result.sanitizedText, /\[PV_REDACTED\]/);
      }
    }
  });
}

const contexts = [
  ['Spanish', 'Resume este ticket de soporte.'],
  ['French', 'Résume ce ticket d’assistance.'],
  ['German', 'Fasse diese Supportanfrage zusammen.'],
  ['Portuguese', 'Resuma este chamado de suporte.'],
  ['Hindi', 'इस सहायता अनुरोध का सारांश दें।'],
  ['Bengali', 'এই সহায়তার অনুরোধটি সংক্ষেপ করুন।'],
  ['Arabic', 'لخّص طلب الدعم هذا.'],
  ['Chinese', '请总结这条支持请求。'],
  ['Japanese', 'このサポート依頼を要約してください。'],
  ['Korean', '이 지원 요청을 요약해 주세요.'],
  ['Russian', 'Кратко изложи этот запрос в поддержку.'],
  ['Thai', 'สรุปคำขอความช่วยเหลือนี้'],
] as const;

const sampleFamilies = new Map(corpus.map(sample => [sample.family, sample]));
for (const [language, context] of contexts) {
  test(language + ' surrounding prose preserves every baseline detection family', () => {
    for (const sample of sampleFamilies.values()) {
      const prefix = context + '\n🧪 ';
      const input = prefix + sample.text + '\nRefund: $48';
      const result = protect(input);
      assert.equal(result.status, sample.labels.some(label => label.action === 'block') ? 'blocked' : 'ok', sample.family);
      assert.equal(result.findings.length, sample.labels.length, sample.family);
      for (const [index, label] of sample.labels.entries()) {
        const found = result.findings[index];
        assert.equal(found.type, label.type, sample.family);
        assert.equal(found.action, label.action, sample.family);
        assert.equal(found.start, prefix.length + label.start, sample.family);
        if (label.action === 'mask') assert.equal(found.end, prefix.length + label.end, sample.family);
        else assert.ok(found.end >= prefix.length + label.end, sample.family);
        if (result.status === 'ok') assert.ok(!result.sanitizedText.includes(sample.text.slice(label.start, label.end)), sample.family);
      }
      if (result.status !== 'ok') continue;
      if (!sample.labels.length) assert.equal(result.sanitizedText, input, sample.family);
      assert.ok(result.sanitizedText.startsWith(prefix), sample.family);
      assert.ok(result.sanitizedText.endsWith('\nRefund: $48'), sample.family);
    }
  });
}
