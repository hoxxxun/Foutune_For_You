const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const User = require('./User');

// 신고 사유 ENUM
const REPORT_REASONS = {
  INSULT: 'insult',
  SEXUAL: 'sexual',
  FRAUD: 'fraud',
  SPAM: 'spam',
  HARASSMENT: 'harassment',
  FAKE_PROFILE: 'fake_profile',
  OTHER: 'other'
};

// 신고 상태 ENUM
const REPORT_STATUS = {
  PENDING: 'pending',
  VALID: 'valid',
  INVALID: 'invalid'
};

// 신고 출처 ENUM
const REPORT_SOURCE = {
  POST: 'post',
  COMMENT: 'comment',
  CHAT: 'chat'
};

// reason별 가중치
const REPORT_WEIGHTS = {
  [REPORT_REASONS.INSULT]: 1,
  [REPORT_REASONS.SPAM]: 1,
  [REPORT_REASONS.FAKE_PROFILE]: 2,
  [REPORT_REASONS.SEXUAL]: 3,
  [REPORT_REASONS.HARASSMENT]: 3,
  [REPORT_REASONS.FRAUD]: 5,
  [REPORT_REASONS.OTHER]: 1
};

const Report = sequelize.define('Report', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  reporterId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'users',
      key: 'id'
    },
    onDelete: 'CASCADE'
  },
  targetId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'users',
      key: 'id'
    },
    onDelete: 'CASCADE'
  },
  reason: {
    type: DataTypes.STRING(50),
    allowNull: false,
    validate: {
      isIn: [Object.values(REPORT_REASONS)]
    }
  },
  source: {
    type: DataTypes.STRING(20),
    allowNull: false,
    validate: {
      isIn: [Object.values(REPORT_SOURCE)]
    }
  },
  sourceId: {
    type: DataTypes.INTEGER,
    allowNull: true,
    comment: '신고 대상 글/댓글/메시지 ID'
  },
  content: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: '신고 내용 (선택)'
  },
  status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: REPORT_STATUS.PENDING,
    validate: {
      isIn: [Object.values(REPORT_STATUS)]
    }
  }
}, {
  tableName: 'reports',
  timestamps: true,
  indexes: [
    {
      fields: ['reporterId']
    },
    {
      fields: ['targetId']
    },
    {
      fields: ['status']
    },
    {
      fields: ['reporterId', 'targetId', 'source', 'sourceId']
    }
  ]
});

// 관계 설정
Report.belongsTo(User, { foreignKey: 'reporterId', as: 'reporter' });
Report.belongsTo(User, { foreignKey: 'targetId', as: 'target' });

// 정적 메서드: reason별 가중치 가져오기
Report.getWeight = function(reason) {
  return REPORT_WEIGHTS[reason] || 1;
};

// 정적 메서드: 모든 reason 가중치 가져오기
Report.getWeights = function() {
  return REPORT_WEIGHTS;
};

// 인스턴스 메서드: 이 신고의 가중치 가져오기
Report.prototype.getWeight = function() {
  return Report.getWeight(this.reason);
};

module.exports = Report;
module.exports.REPORT_REASONS = REPORT_REASONS;
module.exports.REPORT_STATUS = REPORT_STATUS;
module.exports.REPORT_SOURCE = REPORT_SOURCE;
module.exports.REPORT_WEIGHTS = REPORT_WEIGHTS;

