import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { PrismaService } from './prisma';

const DIGIT_ELEMENT: Record<string, 'KIM' | 'MOC' | 'THUY' | 'HOA' | 'THO'> = {
  '0': 'THUY',
  '1': 'THUY',
  '2': 'THO',
  '3': 'MOC',
  '4': 'MOC',
  '5': 'THO',
  '6': 'KIM',
  '7': 'KIM',
  '8': 'THO',
  '9': 'HOA',
};

const ELEMENT_LABELS: Record<string, string> = {
  KIM: 'Kim',
  MOC: 'Mộc',
  THUY: 'Thủy',
  HOA: 'Hỏa',
  THO: 'Thổ',
};

const GENERATING: Record<string, string> = {
  KIM: 'THUY',
  THUY: 'MOC',
  MOC: 'HOA',
  HOA: 'THO',
  THO: 'KIM',
};

class AnalyzeQuery {
  @IsString() plate!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1940) @Max(2030) birthYear?: number;
}

export function getBirthYearElement(year: number): 'KIM' | 'MOC' | 'THUY' | 'HOA' | 'THO' {
  const can = (year - 4) % 10;
  const chi = (year - 4) % 12;
  const canVal = Math.floor(can / 2) + 1;
  const chiGroup = Math.floor((chi % 6) / 2);
  const sum = ((canVal + chiGroup - 1) % 5) + 1;
  const map: Record<number, 'KIM' | 'MOC' | 'THUY' | 'HOA' | 'THO'> = {
    1: 'KIM',
    2: 'THUY',
    3: 'HOA',
    4: 'THO',
    5: 'MOC',
  };
  return map[sum] ?? 'KIM';
}

@Injectable()
export class FengShuiService {
  constructor(private db: PrismaService) {}

  async analyze(plate: string, birthYear?: number) {
    const digits = (plate.replace(/[^0-9]/g, '') || '').split('');
    const last5 = digits.slice(-5);
    const totalSum = digits.reduce((s, d) => s + Number(d), 0);
    const knots = totalSum % 10;

    let evenCount = 0;
    let oddCount = 0;
    const elementCounts: Record<string, number> = { KIM: 0, MOC: 0, THUY: 0, HOA: 0, THO: 0 };

    for (const d of last5) {
      if (Number(d) % 2 === 0) evenCount++;
      else oddCount++;
      const el = DIGIT_ELEMENT[d] ?? 'THO';
      elementCounts[el] = (elementCounts[el] ?? 0) + 1;
    }

    const dominantElement = Object.entries(elementCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'KIM';

    const rules = await this.db.fengShuiRule.findMany({ where: { active: true } });
    const ruleMap = new Map(rules.map((r) => [r.key, r]));

    const digitMeanings = [...new Set(last5)].map((d) => {
      const rule = ruleMap.get(`digit_${d}`);
      return {
        digit: d,
        title: rule?.title ?? `Số ${d}`,
        element: ELEMENT_LABELS[DIGIT_ELEMENT[d] ?? 'THO'],
        weight: rule?.weight ?? 5,
        description: rule?.description ?? 'Ý nghĩa tham khảo theo quan niệm dân gian.',
      };
    });

    const pairKeys = new Set<string>();
    const last5Str = last5.join('');
    for (let i = 0; i < last5Str.length - 1; i++) {
      pairKeys.add(last5Str.slice(i, i + 2));
    }
    const pairMeanings = [...pairKeys]
      .map((pair) => ruleMap.get(`pair_${pair}`))
      .filter((r): r is NonNullable<typeof r> => Boolean(r))
      .map((r) => ({ title: r.title, weight: r.weight, description: r.description }));

    let compatibility: { birthYear: number; userElement: string; plateElement: string; status: string; note: string } | undefined;
    if (birthYear) {
      const userEl = getBirthYearElement(birthYear);
      const isCompatible = userEl === dominantElement || GENERATING[dominantElement] === userEl || GENERATING[userEl] === dominantElement;
      compatibility = {
        birthYear,
        userElement: ELEMENT_LABELS[userEl],
        plateElement: ELEMENT_LABELS[dominantElement],
        status: isCompatible ? 'TƯƠNG HỢP' : 'TRUNG HÒA',
        note: isCompatible
          ? `Mệnh ${ELEMENT_LABELS[userEl]} có sự tương sinh/hòa hợp với ngũ hành ${ELEMENT_LABELS[dominantElement]} của dãy số (mang tính tham khảo).`
          : `Mệnh ${ELEMENT_LABELS[userEl]} và ngũ hành ${ELEMENT_LABELS[dominantElement]} ở mức cân bằng tham khảo.`,
      };
    }

    const yinYangBalance = Math.abs(evenCount - oddCount) <= 1 ? 'Cân bằng Âm Dương' : evenCount > oddCount ? 'Thiên Âm' : 'Thiên Dương';
    const avgWeight = digitMeanings.length
      ? Math.round((digitMeanings.reduce((s, d) => s + d.weight, 0) / digitMeanings.length) * 10) / 10
      : 7;

    return {
      plate,
      totalSum,
      knots,
      yinYang: { even: evenCount, odd: oddCount, summary: yinYangBalance },
      dominantElement: { code: dominantElement, name: ELEMENT_LABELS[dominantElement] },
      referenceScore: Math.min(10, avgWeight + (pairMeanings.length ? 0.5 : 0)),
      digitMeanings,
      pairMeanings,
      compatibility,
      disclaimer: 'Thông tin phong thủy được tổng hợp theo quan niệm dân gian, chỉ mang tính chất tham khảo và giải trí, không phải kết luận khoa học hay cam kết tài lộc.',
    };
  }
}

@Controller('feng-shui')
export class FengShuiController {
  constructor(private service: FengShuiService) {}

  @Get('analyze')
  analyze(@Query() query: AnalyzeQuery) {
    return this.service.analyze(query.plate, query.birthYear);
  }
}
