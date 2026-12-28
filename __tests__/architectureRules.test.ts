import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'src');
const ADR_DIR = path.join(ROOT, 'docs', 'adr');

function walkFiles(dir: string, exts = ['.ts', '.tsx']): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some(ext => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function readRel(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Architecture & ADR Fitness Rules (Zero Technical Debt)', () => {
  it('ADR-0000: docs/adr contains README and all 5 required ADRs with Contexto, Decisión, Alternativas descartadas, Por qué', () => {
    const readme = readRel('docs/adr/README.md');
    const requiredAdrs = [
      '0001-vector-maps-and-clustered-pois.md',
      '0002-multi-route-visualization-and-layer-order.md',
      '0003-turn-by-turn-canonical-adapter-and-voice-categories.md',
      '0004-fail-closed-security-and-honest-ux.md',
      '0005-mobile-ui-stability-safe-area-and-modal-hygiene.md',
    ];

    for (const file of requiredAdrs) {
      const fullPath = path.join(ADR_DIR, file);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(readme).toContain(file);

      const content = fs.readFileSync(fullPath, 'utf8');
      expect(content).toContain('## Contexto');
      expect(content).toContain('## Decisión');
      expect(content).toContain('## Alternativas descartadas');
      expect(content).toContain('## Por qué');
    }
  });

  it('ADR-0001: Vector maps only (no World_Dark_Gray_Base), clean default filter, and GPU-clustered POIs in MapScreen', () => {
    const mapScreen = readRel('src/screens/MapScreen.tsx');
    const exploreScreen = readRel('src/screens/ExploreScreen.tsx');

    expect(mapScreen).not.toContain('World_Dark_Gray_Base');
    expect(exploreScreen).not.toContain('World_Dark_Gray_Base');
    expect(mapScreen).toContain('id="locations-source"');
    expect(mapScreen).toContain('cluster={true}');
    expect(mapScreen).not.toContain('visibleLocations.map(');
    expect(mapScreen).toMatch(/activeFilterId.*useState(?:<string>)?\(\s*'clean'\s*\)/);
  });

  it('ADR-0002: MapLibre route layers omit forward belowLayerID and mount alt-routes before active route', () => {
    const mapScreen = readRel('src/screens/MapScreen.tsx');
    const valhallaService = readRel('src/services/CamperValhallaRoutingService.ts');

    expect(mapScreen).not.toContain('belowLayerID="alt-routes-core"');
    expect(mapScreen).not.toContain('belowLayerID="route-core"');

    const altIdx = mapScreen.indexOf('id="alt-routes-source"');
    const activeIdx = mapScreen.indexOf('id="route-source"');
    expect(altIdx).toBeGreaterThan(-1);
    expect(activeIdx).toBeGreaterThan(altIdx);
    expect(mapScreen).toContain('calculatedRoutes.slice(0, 3)');
    expect(valhallaService).toContain('calculateTruckRoutesWithAlternates');
  });

  it('ADR-0003: TurnByTurnNavigationEngine and SectionRadarTracker always pass explicit TTS categories and speed limit is not hardcoded to 90', () => {
    const navEngine = readRel('src/services/TurnByTurnNavigationEngine.ts');
    const sectionTracker = readRel('src/services/SectionRadarTracker.ts');
    const mapScreen = readRel('src/screens/MapScreen.tsx');

    const extractSpeakCalls = (src: string): string[] => {
      const calls: string[] = [];
      const marker = 'AudioAlertService.speak(';
      let idx = 0;
      while ((idx = src.indexOf(marker, idx)) !== -1) {
        let depth = 1;
        let pos = idx + marker.length;
        while (pos < src.length && depth > 0) {
          if (src[pos] === '(') depth += 1;
          else if (src[pos] === ')') depth -= 1;
          pos += 1;
        }
        calls.push(src.slice(idx, pos));
        idx = pos;
      }
      return calls;
    };

    const navSpeakMatches = extractSpeakCalls(navEngine);
    expect(navSpeakMatches.length).toBeGreaterThan(0);
    for (const call of navSpeakMatches) {
      expect(call).toMatch(/'nav'|'safety'/);
    }

    const trackerSpeakMatches = extractSpeakCalls(sectionTracker);
    expect(trackerSpeakMatches.length).toBeGreaterThan(0);
    for (const call of trackerSpeakMatches) {
      expect(call).toContain("'safety'");
    }

    expect(mapScreen).not.toMatch(/useState(?:<[^>]+>)?\(\s*90\s*\)/);
  });

  it('ADR-0004: Zero hardcoded IBANs, plaintext admin secrets, public VIP promo chips, or fail-open verifyAdminAccess', () => {
    const srcFiles = walkFiles(SRC_DIR);
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/ES(?!00)\d{2}\s?\d{4}\s?\d{4}\s?\d{4}/);
      expect(content).not.toContain('campersites2026');
      expect(content).not.toContain('equipo-ia@proton.me');
      expect(content).not.toContain('FAMILIA-VIP');
    }

    const adminService = readRel('src/services/AdminService.ts');
    expect(adminService).toContain('verifyAdminAccess');
    expect(adminService).toContain('authorized: false');
  });

  it('ADR-0005: No nested <Modal> inside components, stable ExploreScreen header, and all MaterialCommunityIcons names exist in glyphmap', () => {
    const glyphMapPath = path.join(
      ROOT,
      'node_modules',
      'react-native-vector-icons',
      'glyphmaps',
      'MaterialCommunityIcons.json'
    );
    const glyphs = JSON.parse(fs.readFileSync(glyphMapPath, 'utf8')) as Record<string, number>;

    const srcFiles = walkFiles(SRC_DIR);
    const invalidIcons: string[] = [];

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      const rel = path.relative(ROOT, file);

      // Check <Icon name="literal" ...>
      const jsxMatches = content.matchAll(/<Icon[^>]*\bname\s*=\s*["']([a-zA-Z0-9-]+)["']/g);
      for (const m of jsxMatches) {
        if (!(m[1] in glyphs)) {
          invalidIcons.push(`${rel}: <Icon name="${m[1]}" />`);
        }
      }

      // Check icon: 'literal'
      const objMatches = content.matchAll(/\bicon\s*:\s*["']([a-zA-Z0-9-]+)["']/g);
      for (const m of objMatches) {
        if (!(m[1] in glyphs)) {
          invalidIcons.push(`${rel}: icon: '${m[1]}'`);
        }
      }

      // Check no nested <Modal> inside src/components/
      if (rel.startsWith('src/components/')) {
        let depth = 0;
        const modalTokens = content.match(/<\/?Modal\b/g) || [];
        for (const tok of modalTokens) {
          if (tok === '<Modal') {
            depth += 1;
            if (depth > 1) {
              throw new Error(`Nested <Modal> detected in ${rel}`);
            }
          } else {
            depth = Math.max(0, depth - 1);
          }
        }
      }
    }

    expect(invalidIcons).toEqual([]);

    const exploreScreen = readRel('src/screens/ExploreScreen.tsx');
    expect(exploreScreen).not.toMatch(/ListHeaderComponent=\{\s*render[A-Za-z0-9_]+\s*\}/);
  });
});
