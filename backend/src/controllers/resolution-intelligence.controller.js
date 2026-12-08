import {

    getResolutionPerformanceSummary,

    getResolutionFeedbackAnalytics,

    getResolutionSuggestionAnalytics,

    getResolutionClusterAnalytics,

    getResolutionKnowledgeGapAnalytics,

    getResolutionTrends,

    getResolutionIntelligence

} from '../services/resolution-intelligence.service.js';


// ============================================================
// RESOLUTION INTELLIGENCE CONTROLLER
// ============================================================

export const createResolutionIntelligenceController = ({

    performanceFn = getResolutionPerformanceSummary,

    feedbackFn = getResolutionFeedbackAnalytics,

    suggestionsFn = getResolutionSuggestionAnalytics,

    clustersFn = getResolutionClusterAnalytics,

    knowledgeGapsFn = getResolutionKnowledgeGapAnalytics,

    trendsFn = getResolutionTrends,

    intelligenceFn = getResolutionIntelligence

} = {}) => {


    const context = req => ({

        organizationId: req.organization.id,

        role: req.organization.role

    });


    // ========================================================
    // 1. COMPLETE INTELLIGENCE REPORT
    // ========================================================

    const overview = async (req, res, next) => {

        try {

            const result = await intelligenceFn({

                ...context(req),

                days: req.query.days

            });


            return res.status(200).json({

                success: true,

                message:
                    'Resolution intelligence report generated successfully.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // 2. PERFORMANCE SUMMARY
    // ========================================================

    const performance = async (req, res, next) => {

        try {

            const result = await performanceFn({

                ...context(req)

            });


            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // 3. FEEDBACK ANALYTICS
    // ========================================================

    const feedback = async (req, res, next) => {

        try {

            const result = await feedbackFn({

                ...context(req)

            });


            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // 4. SUGGESTION ANALYTICS
    // ========================================================

    const suggestions = async (req, res, next) => {

        try {

            const result = await suggestionsFn({

                ...context(req)

            });


            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // 5. CLUSTER ANALYTICS
    // ========================================================

    const clusters = async (req, res, next) => {

        try {

            const result = await clustersFn({

                ...context(req)

            });


            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // 6. KNOWLEDGE GAP ANALYTICS
    // ========================================================

    const knowledgeGaps = async (req, res, next) => {

        try {

            const result = await knowledgeGapsFn({

                ...context(req)

            });


            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // 7. RESOLUTION TRENDS
    // ========================================================

    const trends = async (req, res, next) => {

        try {

            const result = await trendsFn({

                ...context(req),

                days: req.query.days

            });


            return res.status(200).json({

                success: true,

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    return {

        overview,

        performance,

        feedback,

        suggestions,

        clusters,

        knowledgeGaps,

        trends

    };

};


export const resolutionIntelligenceController =

    createResolutionIntelligenceController();