import {

    rebuildOrganizationLearningMetrics,

    getOrganizationLearningMetrics

} from '../services/feedback-learning.service.js';


// ============================================================
// FEEDBACK LEARNING CONTROLLER
// ============================================================

export const createFeedbackLearningController = ({

    rebuildFn = rebuildOrganizationLearningMetrics,

    getFn = getOrganizationLearningMetrics

} = {}) => {


    const context = req => ({

        organizationId: req.organization.id,

        role: req.organization.role

    });


    // ========================================================
    // 1. REBUILD LEARNING METRICS
    // ========================================================

    const rebuild = async (req, res, next) => {

        try {

            const result = await rebuildFn({

                ...context(req)

            });


            return res.status(200).json({

                success: true,

                message:
                    'Feedback learning metrics rebuilt successfully.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // 2. GET LEARNING METRICS
    // ========================================================

    const list = async (req, res, next) => {

        try {

            const result = await getFn({

                ...context(req),

                feedbackType: req.query.feedbackType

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

        rebuild,

        list

    };

};


export const feedbackLearningController =

    createFeedbackLearningController();