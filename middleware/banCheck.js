const User = require('../models/User');

/**
 * 정지 상태 확인 미들웨어
 * 정지된 사용자의 경우 요청을 차단
 */
async function checkBanStatus(req, res, next) {
  try {
    if (!req.session.userId) {
      return next();
    }

    const user = await User.findByPk(req.session.userId, {
      attributes: ['id', 'banStatus']
    });

    if (!user) {
      return next();
    }

    const banStatus = user.banStatus || 'normal';
    
    if (banStatus !== 'normal') {
      let errorMessage = '이 기능을 사용할 수 없습니다. ';
      if (banStatus === 'suspended') {
        errorMessage += '계정이 일시 정지되었습니다.';
      } else if (banStatus === 'banned') {
        errorMessage += '계정이 영구 정지되었습니다.';
      } else if (banStatus === 'blocked') {
        errorMessage += '계정이 관리자에 의해 차단되었습니다.';
      }

      // API 요청인 경우 JSON 응답
      if (req.path.startsWith('/api/') || req.headers['content-type']?.includes('application/json')) {
        return res.status(403).json({
          success: false,
          error: errorMessage
        });
      }

      // 일반 요청인 경우 에러 페이지 렌더링
      return res.status(403).render('error', { error: errorMessage });
    }

    next();
  } catch (error) {
    console.error('정지 상태 확인 오류:', error);
    next(); // 오류 발생 시 통과 (안전을 위해)
  }
}

module.exports = { checkBanStatus };

