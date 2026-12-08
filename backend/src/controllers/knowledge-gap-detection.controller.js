import {

    detectTicketKnowledgeGaps,

    getTicketKnowledgeGaps

} from '../services/knowledge-gap-detection.service.js';


// ============================================================
// KNOWLEDGE GAP DETECTION CONTROLLER
// ============================================================

export const createKnowledgeGapDetectionController = ({

    detectFn = detectTicketKnowledgeGaps,

    getFn = getTicketKnowledgeGaps

} = {}) => {


    const context = req => ({

        organizationId: req.organization.id,

        role: req.organization.role

    });


    // ========================================================
    // 1. DETECT KNOWLEDGE GAPS
    // ========================================================

    const detect = async (req, res, next) => {

        try {

            const result = await detectFn({

                ...context(req)

            });


            return res.status(200).json({

                success: true,

                message:
                    'Knowledge gap detection completed successfully.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // 2. GET KNOWLEDGE GAPS
    // ========================================================

    const list = async (req, res, next) => {

        try {

            const result = await getFn({

                ...context(req),

                page: req.query.page,

                limit: req.query.limit,

                status: req.query.status,

                severity: req.query.severity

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

        detect,

        list

    };

};


export const knowledgeGapDetectionController =

    createKnowledgeGapDetectionController();