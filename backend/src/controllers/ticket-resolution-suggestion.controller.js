import {

    generateTicketResolutionSuggestions,

    getTicketResolutionSuggestions,

    reviewTicketResolutionSuggestion

} from '../services/ticket-resolution-suggestion.service.js';


// ============================================================
// RESOLUTION SUGGESTION CONTROLLER
// ============================================================

export const createTicketResolutionSuggestionController = ({

    generateFn = generateTicketResolutionSuggestions,

    getFn = getTicketResolutionSuggestions,

    reviewFn = reviewTicketResolutionSuggestion

} = {}) => {


    const context = req => ({

        organizationId: req.organization.id,

        memberId: req.organization.memberId,

        role: req.organization.role

    });


    // ========================================================
    // 1. GENERATE SUGGESTIONS
    // ========================================================

    const generate = async (req, res, next) => {

        try {

            const result = await generateFn({

                ...context(req),

                ticketId: req.params.ticketId,

                limit: req.body?.limit

            });


            return res.status(200).json({

                success: true,

                message:
                    'Resolution suggestions generated successfully.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    // ========================================================
    // 2. GET SUGGESTIONS
    // ========================================================

    const list = async (req, res, next) => {

        try {

            const result = await getFn({

                ...context(req),

                ticketId: req.params.ticketId,

                page: req.query.page,

                limit: req.query.limit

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
    // 3. REVIEW SUGGESTION
    // ========================================================

    const review = async (req, res, next) => {

        try {

            const result = await reviewFn({

                ...context(req),

                ticketId: req.params.ticketId,

                suggestionId: req.params.suggestionId,

                decision: req.body?.decision

            });


            return res.status(200).json({

                success: true,

                message:
                    'Resolution suggestion reviewed successfully.',

                data: result

            });

        } catch (error) {

            return next(error);

        }

    };


    return {

        generate,

        list,

        review

    };

};


export const ticketResolutionSuggestionController =

    createTicketResolutionSuggestionController();