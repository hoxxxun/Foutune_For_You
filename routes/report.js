const express = require('express');
const router = express.Router();
const Report = require('../models/Report');
const User = require('../models/User');
const Block = require('../models/Block');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');

// 인증 미들웨어
function isAuthenticated(req, res, next) {
  if (req.session.userId) {
    return next();
  }
  res.status(401).json({ success: false, error: '로그인이 필요합니다.' });
}

// 정지 상태별 점수 임계값
const SUSPEND_THRESHOLD = 6;  // 기간 정지
const BAN_THRESHOLD = 10;      // 영구 정지

/**
 * 사용자의 누적 신고 점수 계산
 */
async function calculateReportScore(targetId) {
  const validReports = await Report.findAll({
    where: {
      targetId: targetId,
      status: Report.REPORT_STATUS.VALID
    }
  });

  let totalScore = 0;
  validReports.forEach(report => {
    totalScore += Report.getWeight(report.reason);
  });

  return totalScore;
}

/**
 * 사용자의 ban_status 업데이트
 */
async function updateBanStatus(targetId) {
  const score = await calculateReportScore(targetId);
  const user = await User.findByPk(targetId);

  if (!user) {
    return;
  }

  let newStatus = 'normal';

  if (score >= BAN_THRESHOLD) {
    newStatus = 'banned';  // 영구 정지
  } else if (score >= SUSPEND_THRESHOLD) {
    newStatus = 'suspended';  // 기간 정지
  }

  // 상태가 변경된 경우에만 업데이트
  if (user.banStatus !== newStatus) {
    await user.update({ banStatus: newStatus });
    console.log(`사용자 ${targetId}의 ban_status가 ${newStatus}로 변경되었습니다. (누적 점수: ${score})`);
  }
}

/**
 * 허위 신고자 확인 (invalid 신고가 3회 이상인 경우)
 */
async function checkFalseReporter(reporterId) {
  const invalidCount = await Report.count({
    where: {
      reporterId: reporterId,
      status: Report.REPORT_STATUS.INVALID
    }
  });

  return {
    isRestricted: invalidCount >= 3,
    invalidCount: invalidCount
  };
}

/**
 * POST /report
 * 사용자/콘텐츠 신고
 * Body: { target_id, reason, source, source_id?, content? }
 */
router.post('/', isAuthenticated, async (req, res) => {
  try {
    const reporterId = req.session.userId;
    const { target_id, reason, source, source_id, content } = req.body;

    // 필수 필드 검증
    if (!target_id || !reason || !source) {
      return res.status(400).json({
        success: false,
        error: 'target_id, reason, source는 필수입니다.'
      });
    }

    const targetId = parseInt(target_id);

    // 자신을 신고할 수 없음
    if (reporterId === targetId) {
      return res.status(400).json({
        success: false,
        error: '자신을 신고할 수 없습니다.'
      });
    }

    // reason 검증
    if (!Object.values(Report.REPORT_REASONS).includes(reason)) {
      return res.status(400).json({
        success: false,
        error: '유효하지 않은 신고 사유입니다.'
      });
    }

    // source 검증
    if (!Object.values(Report.REPORT_SOURCE).includes(source)) {
      return res.status(400).json({
        success: false,
        error: '유효하지 않은 신고 출처입니다.'
      });
    }

    // 허위 신고자 확인
    const falseReporterCheck = await checkFalseReporter(reporterId);
    if (falseReporterCheck.isRestricted) {
      return res.status(403).json({
        success: false,
        error: `허위 신고가 ${falseReporterCheck.invalidCount}회 누적되어 신고 기능이 제한되었습니다.`
      });
    }

    // 대상 사용자 존재 확인
    const targetUser = await User.findByPk(targetId);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        error: '신고할 사용자를 찾을 수 없습니다.'
      });
    }

    // 중복 신고 확인 (동일 신고자/대상/출처/출처ID)
    const whereClause = {
      reporterId: reporterId,
      targetId: targetId,
      source: source
    };
    
    // sourceId가 있는 경우에만 조건에 추가
    if (source_id) {
      whereClause.sourceId = source_id;
    } else {
      whereClause.sourceId = { [Op.is]: null };
    }
    
    const existingReport = await Report.findOne({
      where: whereClause
    });

    if (existingReport) {
      return res.status(400).json({
        success: false,
        error: '이미 신고한 콘텐츠입니다.'
      });
    }

    // 신고 생성 및 자동 차단
    const report = await Report.create({
      reporterId: reporterId,
      targetId: targetId,
      reason: reason,
      source: source,
      sourceId: source_id || null,
      content: content || null,
      status: Report.REPORT_STATUS.PENDING
    });

    // 신고 시 자동으로 차단 처리
    try {
      // 이미 차단되어 있는지 확인
      const existingBlock = await Block.findOne({
        where: {
          userId: reporterId,
          targetId: targetId
        }
      });

      // 차단되어 있지 않은 경우에만 차단 생성
      if (!existingBlock) {
        await Block.create({
          userId: reporterId,
          targetId: targetId
        });
        console.log(`사용자 ${reporterId}가 ${targetId}를 신고하여 자동 차단되었습니다.`);
      }
    } catch (blockError) {
      // 차단 생성 실패해도 신고는 성공으로 처리
      console.error('자동 차단 처리 중 오류:', blockError);
    }

    res.json({
      success: true,
      message: '신고가 접수되었습니다. 해당 사용자가 자동으로 차단되었습니다.',
      report: {
        id: report.id,
        targetId: report.targetId,
        reason: report.reason,
        source: report.source,
        sourceId: report.sourceId,
        status: report.status,
        createdAt: report.createdAt
      }
    });
  } catch (error) {
    console.error('신고 생성 오류:', error);
    res.status(500).json({
      success: false,
      error: '신고 처리 중 오류가 발생했습니다.'
    });
  }
});

/**
 * POST /report/:reportId/validate
 * 신고 검증 (관리자용 - 유효 신고로 처리)
 * 실제 운영에서는 관리자 권한 확인 필요
 */
router.post('/:reportId/validate', isAuthenticated, async (req, res) => {
  try {
    const reportId = parseInt(req.params.reportId);
    const report = await Report.findByPk(reportId);

    if (!report) {
      return res.status(404).json({
        success: false,
        error: '신고를 찾을 수 없습니다.'
      });
    }

    // 트랜잭션으로 신고 상태 업데이트 및 ban_status 업데이트
    await sequelize.transaction(async (t) => {
      // 신고를 유효로 처리
      await report.update(
        { status: Report.REPORT_STATUS.VALID },
        { transaction: t }
      );

      // 대상 사용자의 ban_status 업데이트
      await updateBanStatus(report.targetId);
    });

    res.json({
      success: true,
      message: '신고가 유효로 처리되었습니다.'
    });
  } catch (error) {
    console.error('신고 검증 오류:', error);
    res.status(500).json({
      success: false,
      error: '신고 검증 중 오류가 발생했습니다.'
    });
  }
});

/**
 * POST /report/:reportId/invalidate
 * 신고 무효 처리 (관리자용 - 허위 신고로 처리)
 */
router.post('/:reportId/invalidate', isAuthenticated, async (req, res) => {
  try {
    const reportId = parseInt(req.params.reportId);
    const report = await Report.findByPk(reportId);

    if (!report) {
      return res.status(404).json({
        success: false,
        error: '신고를 찾을 수 없습니다.'
      });
    }

    // 신고를 무효로 처리
    await report.update({ status: Report.REPORT_STATUS.INVALID });

    res.json({
      success: true,
      message: '신고가 무효로 처리되었습니다.'
    });
  } catch (error) {
    console.error('신고 무효 처리 오류:', error);
    res.status(500).json({
      success: false,
      error: '신고 무효 처리 중 오류가 발생했습니다.'
    });
  }
});

/**
 * GET /report/score/:targetId
 * 특정 사용자의 누적 신고 점수 조회 (관리자용)
 */
router.get('/score/:targetId', isAuthenticated, async (req, res) => {
  try {
    const targetId = parseInt(req.params.targetId);
    const score = await calculateReportScore(targetId);
    const user = await User.findByPk(targetId, {
      attributes: ['id', 'username', 'banStatus']
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: '사용자를 찾을 수 없습니다.'
      });
    }

    res.json({
      success: true,
      targetId: targetId,
      username: user.username,
      banStatus: user.banStatus,
      reportScore: score
    });
  } catch (error) {
    console.error('신고 점수 조회 오류:', error);
    res.status(500).json({
      success: false,
      error: '신고 점수 조회 중 오류가 발생했습니다.'
    });
  }
});

module.exports = router;

